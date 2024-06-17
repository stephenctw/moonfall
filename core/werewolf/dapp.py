from cartesi import DApp, Rollup, RollupData, JSONRouter
import logging
from werewolf.model import Game

logging.basicConfig(level="INFO")
logger = logging.getLogger(__name__)

game = Game()
dapp = DApp()

json_router = JSONRouter()
dapp.add_router(json_router)

"""
The `op` field can be one of the following:
`join` - for anyone to join a game
`dispatch` - for the MODERATOR to dispatch roles to other players
`secrete_move` - for alive players to act during `night` phases; WEREWOLF can kill, VILLAGERs don't do anything
`kill` - for MODERATOR to reveal the victim of `night` phases
`vote` - for alive players to vote out suspected WEREWOLF during `day` phases
`reveal` - for MODERATOR to reveal everyone's identity can call it a game
"""

@json_router.advance({"op": "join"})
def handle_join(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    pub_key = json_data["pub_key"]

    game.new_player(id, pub_key)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@json_router.advance({"op": "dispatch"})
def handle_dispatch(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    encrypted_roles = json_data["encrypted_roles"]

    game.dispatch_roles(id, encrypted_roles)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@json_router.advance({"op": "secrete_move"})
def handle_secrete_move(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    secrete_move = json_data["secrete_move"]

    game.secrete_move(id, secrete_move)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@json_router.advance({"op": "kill"})
def handle_kill(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    victim = json_data["victim"]

    game.kill(id, victim)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@json_router.advance({"op": "vote"})
def handle_vote(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    candidate = json_data["candidate"]

    game.vote(id, candidate)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@json_router.advance({"op": "reveal"})
def handle_reveal(rollup: Rollup, data: RollupData):
    id = data.metadata.msg_sender.upper()
    json_data = data.json_payload()
    private_keys = json_data["private_keys"]

    game.reveal(id, private_keys)
    # rollup.report('0x' + name.encode('utf-8').hex())
    return True

@dapp.advance()
def default_handler(rollup: Rollup, data: RollupData):
    rollup.report('0x' + 'Unknown Operation'.encode('utf-8').hex())
    return True

@dapp.inspect()
def handle_inspect(rollup: Rollup, data: RollupData):
    state = game.state()
    rollup.notice('0x' + state.encode('utf-8').hex())
    return True

if __name__ == '__main__':
    dapp.run()
