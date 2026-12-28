#!/usr/bin/env python3
"""Check real Git metadata, including commits introduced through a merge or bundle."""
from pathlib import Path
import subprocess
import sys


def git(*args):
    return subprocess.check_output(["git", *args]).decode(errors="replace").rstrip("\n")


def check(name, email, role):
    domain = email.rpartition("@")[2].lower().rstrip(".")
    if (name.strip().casefold() == "kavo integration" or not domain
            or domain == "localhost" or domain.endswith((".localhost", ".invalid", ".(none)"))):
        sys.exit(f"{role}: placeholder Git identity. Check user.name, user.email and GIT_* overrides.")


def check_history(revision):
    rows = git("log", "--format=%h%x00%an%x00%ae%x00%cn%x00%ce", "--end-of-options", revision, "--")
    for row in rows.splitlines():
        commit, author, mail, committer, address = row.split("\0")
        check(author, mail, f"{commit} author")
        check(committer, address, f"{commit} committer")


def install(source=None):
    # Never replace custom hooks or point Git at executable files from a checkout.
    if subprocess.run(["git", "config", "--get", "core.hooksPath"], stdout=subprocess.DEVNULL).returncode != 1:
        sys.exit("Existing core.hooksPath. Integrate the identity checks into your current hooks.")
    directory = Path(git("rev-parse", "--git-path", "hooks"))
    hooks = [directory / event for event in ("prepare-commit-msg", "pre-push")]
    script = Path(__file__).read_bytes()
    for hook in hooks:
        if hook.is_symlink() or (hook.exists() and hook.read_bytes() != script):
            sys.exit(f"Existing hook left unchanged: {hook}")
    if source:
        name, email = (git("-C", source, "config", "--get", key) for key in ("user.name", "user.email"))
        check(name, email, "source")
        git("config", "--local", "user.name", name)
        git("config", "--local", "user.email", email)
    directory.mkdir(exist_ok=True)
    for hook in hooks:
        if not hook.exists():
            with hook.open("xb") as output:
                output.write(script)
        hook.chmod(0o755)


event = Path(__file__).name
if event == "prepare-commit-msg":
    for role in ("AUTHOR", "COMMITTER"):
        identity = git("var", f"GIT_{role}_IDENT").rsplit(" ", 2)[0]
        name, email = identity[:-1].rsplit(" <", 1)
        check(name, email, role)
elif event == "pre-push":
    for update in sys.stdin:
        _, tip, _, _ = update.split()
        if tip.strip("0") and git("cat-file", "-t", tip + "^{}") == "commit":
            check_history(tip)
elif sys.argv[1:2] == ["install"]:
    install(*sys.argv[2:])
elif len(sys.argv) == 2:
    check_history(sys.argv[1])
elif len(sys.argv) == 1:
    if Path(".git").exists():
        check_history("HEAD")
    else:
        print("Source archive without Git metadata: history not checked")
else:
    sys.exit("Usage: git-identity.py [revision | install [source]]")
