"""Run the interactive Cartesi CLI and the local game as one foreground job."""

import os
import pty
import re
import signal
import socket
import subprocess
import sys
import termios
import threading
import time
from pathlib import Path

ADDRESS = r"0x[0-9a-fA-F]{40}"
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
DEPLOYED = re.compile(r"moonfall contract deployed at (" + ADDRESS + ")")
LOG = Path(".moonfall/devnet.log")


def check_ports(existing):
    for port in [5174, 5274] if existing else [6751, 5174, 5274]:
        with socket.socket() as sock:
            if sock.connect_ex(("127.0.0.1", port)) == 0:
                raise SystemExit(
                    f"Port {port} is already in use. Stop the previous launcher first. "
                    "Use ./start devnet APP to attach to a running local Cartesi node."
                )


def main(args):
    test = (
        args[0]
        if args
        in (
            ["--test"],
            ["--test-pack"],
            ["--test-portal"],
            ["--test-wallet"],
            ["--test-lifecycle"],
            ["--test-dispute"],
        )
        else ""
    )
    dispute = test == "--test-dispute"
    if test:
        args = []
    if len(args) > 1 or (args and not re.fullmatch(ADDRESS, args[0])):
        raise SystemExit(
            "Usage: ./start devnet [0xLOCAL_APPLICATION|--test|--test-pack|--test-portal|--test-wallet|--test-lifecycle|--test-dispute]"
        )
    if not hasattr(termios, "tcsetwinsize"):
        raise SystemExit("Install Python 3.11 or newer first.")
    check_ports(args)
    env = {
        k: v for k, v in os.environ.items() if not k.startswith(("VITE_", "KEEPER_"))
    }
    children = []
    node = None

    def launch(*command, **streams):
        child = subprocess.Popen(
            ["./start", *command], env=env, start_new_session=True, **streams
        )
        children.append(child)
        return child

    def stop(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, stop)
    try:
        if args:
            app = args[0]
        else:
            LOG.parent.mkdir(exist_ok=True)
            print(f"Building the Cartesi Machine and starting Dave. Logs in {LOG}")
            print(
                "Use a trusted network. Docker publishes Anvil with unlocked test accounts on port 6751."
            )
            master, slave = pty.openpty()
            termios.tcsetwinsize(slave, (32, 120))
            node = launch(
                "dispute" if dispute else "prt", stdin=slave, stdout=slave, stderr=slave
            )
            os.close(slave)
            ready = threading.Event()
            interactive = threading.Event()
            app = None

            def drain():
                nonlocal app
                tail = ""
                with LOG.open("wb", buffering=0) as log:
                    while True:
                        try:
                            chunk = os.read(master, 8192)
                        except OSError:
                            break
                        if not chunk:
                            break
                        log.write(chunk)
                        tail = (tail + chunk.decode(errors="replace"))[-4096:]
                        if match := DEPLOYED.search(ANSI.sub("", tail)):
                            app = match[1]
                        if "View logs" in tail:
                            interactive.set()
                            if app:
                                ready.set()

            threading.Thread(target=drain, daemon=True).start()
            end = time.monotonic() + 1200
            while not ready.wait(1):
                if node.poll() is not None or time.monotonic() > end:
                    raise SystemExit(f"Cartesi startup failed. See {LOG}")
        if dispute:
            if launch("verify", app).wait():
                raise SystemExit("Dispute verification failed.")
            return
        print(f"Preparing nine Anvil L1 wallets for {app}")
        if launch(
            "mock", app, "--fixture" if test == "--test-pack" else "--l1-only"
        ).wait():
            raise SystemExit("Could not fund the local game.")

        def paid_pack():
            subprocess.run(
                ["node", "tests/frontend/devnet.mjs", app, "--pack"],
                env=env,
                check=True,
            )

        if test == "--test-pack":
            paid_pack()
            return
        keeper = launch("keeper", app, "--submit")
        web = launch("web", app)
        print("Open http://127.0.0.1:5174/ when Vite is ready. Ctrl+C stops the game.")
        if test:
            end = time.monotonic() + 60
            while web.poll() is None and time.monotonic() < end:
                with socket.socket() as sock:
                    if sock.connect_ex(("127.0.0.1", 5174)) == 0:
                        break
                time.sleep(1)
            else:
                raise SystemExit("Web launcher failed")
            if launch("test-wallet", "--portal").wait():
                raise SystemExit("Manual Portal deposit checks failed.")
            if test == "--test-lifecycle":
                for outcome in ("--honest", "--honest", "--wolf-win"):
                    subprocess.run(
                        ["node", "tests/frontend/devnet.mjs", app, outcome],
                        env=env,
                        check=True,
                    )
                for options in [[], ["--claim"]]:
                    if options:
                        subprocess.run(
                            ["node", "tests/frontend/voucher-clock.mjs", app],
                            env=env,
                            check=True,
                        )
                    if launch("test-wallet", "--earnings", "--series", *options).wait():
                        raise SystemExit("Withdrawal lifecycle failed")
                if launch("monitor", app, "--once").wait():
                    raise SystemExit("Custody check failed")
                return
            if test != "--test-wallet":
                paid_pack()
            if test == "--test-portal":
                return
            if test == "--test" and launch("test-devnet").wait():
                raise SystemExit("Browser devnet checks failed.")
            if launch("test-wallet").wait():
                raise SystemExit("Wallet browser checks failed.")
            return
        while True:
            for child in (node, keeper, web):
                if child and child.poll() is not None:
                    raise SystemExit(
                        f"{child.args[1]} exited with code {child.returncode}"
                    )
            time.sleep(1)
    except KeyboardInterrupt:
        print("Stopping local game…")
        if test:
            raise SystemExit("Local test interrupted") from None
    finally:
        for child in reversed(children):
            if child.poll() is not None:
                continue
            if child is node and interactive.is_set():
                os.write(master, b"q")
            else:
                os.killpg(child.pid, signal.SIGTERM)
            try:
                child.wait(timeout=45 if child is node else 5)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid, signal.SIGKILL)
                child.wait()
        if node:
            os.close(master)


if __name__ == "__main__":
    main(sys.argv[1:])
