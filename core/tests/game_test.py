from cartesi.testclient import TestClient
import pytest
import json
import jsonpickle
import random
import rsa

from werewolf.dapp import dapp
from werewolf.model import Game, NUMBER_OF_PLAYER, Role, Phase

@pytest.fixture
def dapp_client() -> TestClient:
    client = TestClient(dapp)
    return client

# This is a long yet silly simulation test of the game flow,
# there are a more edge cases to be covered.
# One can develop a workable client based on this example.
def test_simple_game_flow(dapp_client: TestClient):
    # initial game state inspection
    game = inspect_state(dapp_client)
    assert(game._phase == Phase.JOIN)

    player_ids = [
        "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266".upper(),
        "0x70997970C51812dc3A010C7d01b50e0d17dc79C8".upper(),
        "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC".upper(),
        "0x90F79bf6EB2c4f870365E785982E1f101E93b906".upper(),
        "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65".upper(),
        "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc".upper()
    ]
    private_keys = {}

    data = {
        'op': 'join',
        'pub_key': 'blahblahblah'
    }
    for i in range(NUMBER_OF_PLAYER):
        # initialize keys for each player and join the game
        msg_sender = player_ids[i]
        (public_key, private_key) = rsa.newkeys(2048, poolsize=16)
        private_keys[msg_sender] = private_key

        data['pub_key'] = public_key.save_pkcs1("DER").hex()
        advance_with_json(dapp_client, data, msg_sender)

    game = inspect_state(dapp_client)
    assert(game._phase == Phase.DISPATCH)

    # randomly choose a werewolf and send out all roles
    other_players = list(game._players.keys())
    other_players.remove(game._moderator)
    werewolf = random.choice(other_players)

    victim_list = list(other_players)
    victim_list.remove(werewolf)


    data = {
        'op': 'dispatch',
        'encrypted_roles': 'blahblahblah'
    }
    encrypted_roles = {}
    for i in range(0, NUMBER_OF_PLAYER):
        player_id = player_ids[i]
        if player_id == game._moderator:
            continue
        elif player_id == werewolf:
            encrypted_roles[player_id] = rsa.encrypt(Role.WEREWOLF.name.encode(
            ), rsa.PublicKey.load_pkcs1(bytes.fromhex(game._players[player_id].pub_key), "DER")).hex()
        else:
            encrypted_roles[player_id] = rsa.encrypt(Role.VILLAGER.name.encode(
            ), rsa.PublicKey.load_pkcs1(bytes.fromhex(game._players[player_id].pub_key), "DER")).hex()

    data['encrypted_roles'] = encrypted_roles
    advance_with_json(dapp_client, data, game._moderator)

    game = inspect_state(dapp_client)
    # verify the game phase, and every player's role
    # also for those
    assert(game._phase == Phase.NIGHT)

    data = {
        'op': 'secrete_move',
        'secrete_move': 'blahblahblah'
    }
    victim = ''
    for player_id in other_players:
        private_key = private_keys[player_id]
        encrypted_role = game._players[player_id].encrypted_role
        role_name = rsa.decrypt(bytes.fromhex(encrypted_role), private_key).decode()

        if player_id == werewolf:
            assert(role_name == Role.WEREWOLF.name)

            victim = random.choice(victim_list)
            data['secrete_move'] = rsa.encrypt(victim.encode(
            ), rsa.PublicKey.load_pkcs1(bytes.fromhex(game._players[game._moderator].pub_key), "DER")).hex()
        else:
            assert(role_name == Role.VILLAGER.name)

            data['secrete_move'] = rsa.encrypt("dummy".encode(
            ), rsa.PublicKey.load_pkcs1(bytes.fromhex(game._players[game._moderator].pub_key), "DER")).hex()

        advance_with_json(dapp_client, data, player_id)

    data = {
        'op': 'kill',
        'victim': victim
    }

    advance_with_json(dapp_client, data, game._moderator)
    game = inspect_state(dapp_client)
    assert(game._phase == Phase.DAY)
    assert(not game._players[victim].alive)
    other_players.remove(victim)

    # everyone vote out WEREWOLF
    data = {
        'op': 'vote',
        'candidate': werewolf
    }
    for player_id in other_players:
        advance_with_json(dapp_client, data, player_id)

    game = inspect_state(dapp_client)
    assert(game._phase == Phase.NIGHT)

    data = {
        'op': 'reveal',
        'private_keys': {
            # prepare private keys for serialization
            k: v.save_pkcs1("DER").hex() for k, v in private_keys.items()
        }
    }
    advance_with_json(dapp_client, data, game._moderator)

    game = inspect_state(dapp_client)
    assert(game._phase == Phase.END)
    assert(not game._players[werewolf].alive)

def inspect_state(dapp_client: TestClient):
    dapp_client.send_inspect(hex_payload='0x')
    inspect_state = dapp_client.rollup.notices[-1]['data']['payload']

    return jsonpickle.decode(bytes.fromhex(inspect_state[2:]), classes=Game)

def advance_with_json(dapp_client: TestClient, data, msg_sender):
    json_dump = json.dumps(data)
    hex_payload = '0x' + json_dump.encode('utf-8').hex()
    dapp_client.send_advance(hex_payload=hex_payload, msg_sender=msg_sender)
