"""Serve the static demo on loopback, even with another preview running."""

import errno
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


def preview(port=5176):
    handler = partial(SimpleHTTPRequestHandler, directory=".moonfall/demo")
    try:
        return ThreadingHTTPServer(("127.0.0.1", port), handler)
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        print(f"Port {port} is busy. Choosing a free port.")
        return ThreadingHTTPServer(("127.0.0.1", 0), handler)


if __name__ == "__main__":
    with preview() as server:
        print(
            f"Open http://127.0.0.1:{server.server_port}/ · Ctrl+C to stop", flush=True
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
