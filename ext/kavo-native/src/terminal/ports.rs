use std::collections::{BTreeSet, HashMap};
use std::path::Path;
use std::process::Command;

fn descendants(root: u32, table: &str) -> BTreeSet<u32> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for line in table.lines() {
        let mut ids = line
            .split_whitespace()
            .filter_map(|v| v.parse::<u32>().ok());
        if let (Some(pid), Some(parent)) = (ids.next(), ids.next()) {
            children.entry(parent).or_default().push(pid);
        }
    }
    let mut pending = vec![root];
    let mut owned = BTreeSet::new();
    while let Some(pid) = pending.pop() {
        if owned.insert(pid) {
            pending.extend(children.remove(&pid).unwrap_or_default());
        }
    }
    owned
}

fn parse(text: &str, owned: &BTreeSet<u32>) -> Vec<i32> {
    let mut selected = false;
    let mut ports = BTreeSet::new();
    for line in text.lines() {
        if let Some(pid) = line.strip_prefix('p') {
            selected = pid.parse().is_ok_and(|pid| owned.contains(&pid));
        } else if selected
            && let Some((_, port)) = line
                .strip_prefix('n')
                .and_then(|name| name.rsplit_once(':'))
            && let Ok(port) = port.parse::<u16>()
            && port != 0
        {
            ports.insert(i32::from(port));
        }
    }
    ports.into_iter().collect()
}

pub(super) fn listening(root: u32) -> Result<Vec<i32>, String> {
    let table = Command::new("/bin/ps")
        .args(["-ax", "-o", "pid=,ppid="])
        .output()
        .map_err(|_| "无法读取终端子进程。")?;
    if !table.status.success() {
        return Err("无法读取终端子进程。".into());
    }
    let owned = descendants(root, &String::from_utf8_lossy(&table.stdout));
    let filter = owned
        .iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let tool = ["/usr/sbin/lsof", "/usr/bin/lsof", "/sbin/lsof"]
        .into_iter()
        .find(|path| Path::new(path).is_file())
        .ok_or("找不到 lsof，无法查看端口。")?;
    let result = Command::new(tool)
        .args(["-nP", "-a", "-p", &filter, "-iTCP", "-sTCP:LISTEN", "-Fpn"])
        .output()
        .map_err(|_| "无法查询监听端口。")?;
    if !result.status.success() && !(result.status.code() == Some(1) && result.stderr.is_empty()) {
        return Err("未能确认监听端口，请重新检查。".into());
    }
    Ok(parse(&String::from_utf8_lossy(&result.stdout), &owned))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_includes_the_selected_shell_and_its_descendants() {
        let owned = descendants(12, "1 0\n11 1\n12 1\n15 14\n14 12\n24 11\n");
        assert_eq!(owned, BTreeSet::from([12, 14, 15]));
        assert_eq!(
            parse(
                "p11\nn*:8000\np15\nn[::1]:4000\np14\nn*:3000\nn127.0.0.1:4000\np24\nn*:80",
                &owned
            ),
            [3000, 4000]
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn reads_a_live_local_tcp_listener() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = i32::from(server.local_addr().unwrap().port());
        assert!(listening(std::process::id()).unwrap().contains(&port));
    }
}
