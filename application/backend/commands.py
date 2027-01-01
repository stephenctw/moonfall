"""Validate the command envelope and resolve temporary seat signers."""

import re

from infrastructure.validation import require

from .rules import SESSION_ACTIONS


def authorize(bindings, actor, cmd):
    require(
        isinstance(cmd, dict)
        and type(cmd.get("version")) is int
        and cmd["version"] == 1
    )
    room, action, value = cmd.get("game"), cmd.get("action"), cmd.get("value")
    require(isinstance(room, str) and re.fullmatch("[a-z0-9-]{1,32}", room))
    require(isinstance(actor, str) and re.fullmatch("0x[0-9a-f]{40}", actor))
    require(isinstance(action, str) and type(cmd.get("turn")) is int)
    if action in ("timeout", "confirm", "challenge"):
        require(value is None)
    # Resolve the InputBox sender before gameplay. Replay and accounting use
    # the owning seat, never the temporary transaction signer.
    sessions = bindings.get(room, {})
    if "owner" in cmd:
        owner = cmd["owner"]
        require(
            action in SESSION_ACTIONS
            and isinstance(owner, str)
            and sessions.get(owner) == actor,
            "Unauthorized game session",
        )
        actor = owner
    if "session" in cmd:
        session = cmd["session"]
        require(
            action in ("create", "join")
            and isinstance(session, str)
            and re.fullmatch("0x[0-9a-f]{40}", session)
            and session != actor
            and session != "0x" + "0" * 40
            and session not in sessions.values(),
            "Invalid game session",
        )
    return room, action, value, actor, sessions
