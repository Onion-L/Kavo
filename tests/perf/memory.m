#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <libproc.h>
#include <sqlite3.h>
#include <sys/resource.h>
#include <unistd.h>

static id attribute(AXUIElementRef node, CFStringRef key) {
    CFTypeRef value = NULL;
    AXUIElementCopyAttributeValue(node, key, &value);
    return CFBridgingRelease(value);
}

static void buttons(AXUIElementRef node, NSMutableDictionary *rows) {
    if ([attribute(node, kAXRoleAttribute) isEqual:@"AXButton"]) {
        NSString *label = attribute(node, kAXDescriptionAttribute);
        if ([label isEqual:@"KavoShort"] || [label isEqual:@"KavoLong"])
            rows[label] = (__bridge id)node;
    }
    for (id child in attribute(node, kAXChildrenAttribute))
        buttons((__bridge AXUIElementRef)child, rows);
}

static BOOL selected(sqlite3_stmt *query, const char *id) {
    BOOL ok = sqlite3_step(query) == SQLITE_ROW &&
              sqlite3_column_type(query, 0) == SQLITE_TEXT &&
              !strcmp((const char *)sqlite3_column_text(query, 0), id);
    sqlite3_reset(query);
    return ok;
}

static void readiness(AXUIElementRef node, BOOL *input, BOOL *reply) {
    NSString *role = attribute(node, kAXRoleAttribute);
    if (([role isEqual:@"AXTextArea"] || [role isEqual:@"AXTextField"]) &&
        [attribute(node, kAXDescriptionAttribute) isEqual:@"Message"] &&
        [attribute(node, kAXEnabledAttribute) boolValue]) *input = YES;
    if ([role isEqual:@"AXStaticText"] && [attribute(node, kAXValueAttribute) isEqual:@"KavoLastReply"])
        *reply = YES;
    for (id child in attribute(node, kAXChildrenAttribute)) {
        if (*input && *reply) break;
        readiness((__bridge AXUIElementRef)child, input, reply);
    }
}

static int startup(const char *path, int round) {
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:@(path)];
    task.standardOutput = NSFileHandle.fileHandleWithNullDevice;
    NSProcessInfo *system = NSProcessInfo.processInfo;
    double start = system.systemUptime;
    if (![task launchAndReturnError:NULL]) return 1;
    pid_t pid = task.processIdentifier;
    AXUIElementRef root = AXUIElementCreateApplication(pid);
    @try {
        BOOL ready = NO;
        while (task.running && system.systemUptime - start < 8 && !ready) {
            @autoreleasepool {
                for (id window in attribute(root, kAXWindowsAttribute)) {
                    BOOL input = NO, reply = NO;
                    readiness((__bridge AXUIElementRef)window, &input, &reply);
                    if (input && reply) ready = YES;
                }
            }
            if (!ready) usleep(8000);
        }
        double elapsed = system.systemUptime - start;
        if (!ready) {
            fprintf(stderr, "Expected an enabled composer and the last restored reply in the same window.\n");
            return 1;
        }
        NSMutableDictionary *rows = [NSMutableDictionary dictionary];
        buttons(root, rows);
        if (rows.count != 2) return 1;
        sleep(10);
        struct rusage_info_v4 usage;
        NSMutableArray<NSNumber *> *samples = [NSMutableArray array];
        if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage)) return 1;
        uint64_t initial = usage.ri_interrupt_wkups;
        double idle = system.systemUptime;
        for (int i = 0; i < 5; i++) {
            sleep(1);
            if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage)) return 1;
            [samples addObject:@(usage.ri_phys_footprint)];
        }
        double wake = (usage.ri_interrupt_wkups - initial) / (system.systemUptime - idle);
        [samples sortUsingSelector:@selector(compare:)];
        if (round >= 0)
            printf("KAVO_START [%d,%.6f,%.6f]\n", round, elapsed * 1000, samples[2].doubleValue / 1e6);
        else
            printf("%.2f | %.2f | %.2f | %.2f\n", elapsed * 1000, samples[2].doubleValue / 1e6,
                   usage.ri_lifetime_max_phys_footprint / 1e6, wake);
        return 0;
    } @finally {
        CFRelease(root);
        if (task.running) [task terminate];
        [task waitUntilExit];
    }
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (!AXIsProcessTrusted()) {
            fprintf(stderr, "Terminal needs macOS Accessibility access for the isolated client.\n");
            return 1;
        }
        if (argc == 2 && !strcmp(argv[1], "--check")) return 0;
        if (argc == 4 && !strcmp(argv[1], "--startup")) return startup(argv[2], atoi(argv[3]));
        if (argc != 7) return 1;
        AXUIElementRef system = AXUIElementCreateSystemWide();
        AXUIElementSetMessagingTimeout(system, 30);
        CFRelease(system);
        pid_t pid = atoi(argv[1]);
        NSRunningApplication *app = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
        if (![app.bundleIdentifier isEqual:@"app.kavo.residency"]) return 1;
        AXUIElementRef root = AXUIElementCreateApplication(pid);
        NSMutableDictionary *rows = [NSMutableDictionary dictionary];
        for (id window in attribute(root, kAXWindowsAttribute))
            buttons((__bridge AXUIElementRef)window, rows);
        CFRelease(root);
        if (rows.count != 2) {
            fprintf(stderr, "Expected both synthetic sessions in the isolated window.\n");
            return 1;
        }

        sqlite3 *db;
        sqlite3_stmt *query;
        const char *sql = "SELECT current FROM selection WHERE id=1";
        if (sqlite3_open_v2(argv[2], &db, SQLITE_OPEN_READONLY, NULL) != SQLITE_OK ||
            sqlite3_busy_timeout(db, 1000) != SQLITE_OK ||
            sqlite3_prepare_v2(db, sql, -1, &query, NULL) != SQLITE_OK || !selected(query, "s1"))
            return 1;
        const int count = atoi(argv[3]), rest = atoi(argv[4]);
        const double interval = atoi(argv[6]) / 1000.0;
        if (count < 0 || count % 2 || rest < 5 || interval <= 0) return 1;
        for (int i = 0; i < count; i++) {
            double start = NSProcessInfo.processInfo.systemUptime;
            if (strcmp(argv[5], "idle")) {
                id button = rows[i % 2 ? @"KavoLong" : @"KavoShort"];
                AXError error = AXUIElementPerformAction((__bridge AXUIElementRef)button, kAXPressAction);
                while (!selected(query, i % 2 ? "s1" : "s2")) {
                    if (NSProcessInfo.processInfo.systemUptime - start > 30) {
                        fprintf(stderr, "Switch %d/%d did not reach SQLite (AX %d).\n", i + 1, count, error);
                        return 1;
                    }
                    usleep(7000);
                }
            }
            double remaining = start + interval - NSProcessInfo.processInfo.systemUptime;
            if (remaining > 0) usleep(remaining * 1e6);
        }
        sqlite3_finalize(query);
        sqlite3_close(db);

        sleep(rest - 5);
        struct rusage_info_v4 usage;
        NSMutableArray<NSNumber *> *samples = [NSMutableArray array];
        for (int i = 0; i < 5; i++) {
            sleep(1);
            if (proc_pid_rusage(pid, RUSAGE_INFO_V4, (rusage_info_t *)&usage)) return 1;
            [samples addObject:@(usage.ri_phys_footprint)];
        }
        [samples sortUsingSelector:@selector(compare:)];
        printf("%.2f | %.2f\n", samples[2].doubleValue / 1e6,
               usage.ri_lifetime_max_phys_footprint / 1e6);
    }
}
