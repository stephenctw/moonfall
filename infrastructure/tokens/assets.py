"""Single standard 18-decimal ERC-20. Addresses are part of the machine image."""

import json
from pathlib import Path

from infrastructure.validation import binary, require

UNIT = 10**18


def config():
    deployment = Path(__file__).with_name("deployment.json")
    settings = json.loads(
        (
            deployment
            if deployment.exists()
            else Path(__file__).with_name("assets.json")
        ).read_text()
    )
    for field in ("portal", "token", "operator"):
        value = settings[field]
        require(value.startswith("0x") and any(binary(value[2:], 20)))
    require(len(set(settings.values())) == 4 and type(settings["chain"]) is int)
    if deployment.exists():
        networks = json.loads(Path(__file__).with_name("networks.json").read_text())
        require(settings["portal"] == networks["portal"])
        require(
            any(
                settings["chain"] == networks[name]["chain"]
                and settings["token"] == networks[name]["token"]
                for name in ("testnet", "mainnet")
            )
        )
    else:
        require(settings["chain"] == 31337)
    return settings


class Assets:
    def __init__(self, settings):
        self.settings = dict(settings)
        self.profit = 0
        self.deposited = 0
        self.dust = {}
        self.withdrawals = {}
        self.outputs = []  # References in issuance order, stable across wallets.
        self.issued = 0
        self.last_deposit = -1

    def deposit(self, balances, sender, data, index):
        require(sender == self.settings["portal"] and index > self.last_deposit)
        require(len(data) >= 72 and "0x" + data[:20].hex() == self.settings["token"])
        owner = "0x" + data[20:40].hex()
        amount = int.from_bytes(data[40:72], "big")
        require(amount and any(data[20:40]))
        whole, dust = divmod(amount + self.dust.get(owner, 0), UNIT)
        require(balances.get(owner, 0) + whole < 2**53)
        balances[owner] = balances.get(owner, 0) + whole
        self.dust[owner] = dust
        self.last_deposit = index
        self.deposited += amount
        return {"action": "deposit", "actor": owner, "amount": str(amount)}

    def withdraw(self, balances, owner, cmd, index):
        require(set(cmd) == {"version", "action", "amount", "nonce"})
        require(type(cmd["version"]) is int and cmd["version"] == 1)
        require(
            cmd["action"] in ("withdraw", "withdraw_profit")
            and type(cmd["nonce"]) is int
        )
        profit = cmd["action"] == "withdraw_profit"
        if profit:
            require(owner == self.settings["operator"], "Deployer signature required")
        require(owner.startswith("0x") and any(binary(owner[2:], 20)))
        records = self.withdrawals.get(owner, [])
        require(cmd["nonce"] == len(records))
        raw = cmd["amount"]
        require(
            isinstance(raw, str)
            and raw.isascii()
            and raw.isdecimal()
            and len(raw) <= 78
        )
        amount = int(raw)
        funds = (
            self.profit
            if profit
            else balances.get(owner, 0) * UNIT + self.dust.get(owner, 0)
        )
        require(0 < amount <= funds)
        # ERC-20 transfer(address,uint256), always to the authenticated sender.
        data = "0xa9059cbb" + owner[2:].zfill(64) + f"{amount:064x}"
        if profit:
            self.profit -= amount
        else:
            balances[owner], self.dust[owner] = divmod(funds - amount, UNIT)
        self.withdrawals.setdefault(owner, []).append(
            {
                "input": index,
                "amount": str(amount),
                "nonce": len(records),
                "profit": profit,
            }
        )
        self.outputs.append(self.withdrawals[owner][-1])
        self.issued += amount
        return {
            "destination": self.settings["token"],
            "value": "0x" + "00" * 32,
            "payload": data,
        }

    def rollback(self, balances, owner):
        require(self.outputs and self.withdrawals[owner][-1] is self.outputs[-1])
        record = self.withdrawals[owner].pop()
        self.outputs.pop()
        self.issued -= int(record["amount"])
        amount = int(record["amount"])
        if record["profit"]:
            self.profit += amount
        else:
            funds = balances[owner] * UNIT + self.dust[owner]
            balances[owner], self.dust[owner] = divmod(funds + amount, UNIT)
