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

int main(int argc, char **argv) {
    @autoreleasepool {
        if (!AXIsProcessTrusted()) {
            fprintf(stderr, "Terminal needs macOS Accessibility access for the isolated client.\n");
            return 1;
        }
        if (argc == 2 && !strcmp(argv[1], "--check")) return 0;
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
        const char *sql = "SELECT json_extract(snapshot,'$.current') FROM workspace WHERE id=1";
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
                // An AX timeout can still result in a committed switch. Never replay it.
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

        // All rounds return to the long session. Use the last five seconds of quiet.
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
