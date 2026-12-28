# Moonfall Pack player guide

Open **How to play → Pack rules** in the lobby or **Pack rules** at a nine-seat table. The clock keeps running while the guide is open.

Pack has **eight players and one moderator**. Everyone contributes to the moderator draw. In solo and pass-and-play games the computer takes the moderator seat. Choose free play or a deposit in a human room. Bot Pack uses 2,500 mCTSI per seat. Before starting, approve and deposit from the shared Anvil wallets through the ERC-20 Portal. Reuse their available L2 balances in later matches. Wallet transactions may still cost gas.

## Playing for CTSI

Set **Table size → Pack** and choose **Seat deposit**. The default has no stake. Before registration, fund your wallet through **Deposit / withdraw** in the L2 bar. A positive balance is required even if the room locks nothing. Reserving and leaving a waiting room costs nothing. When all nine seats are ready the host starts registration. All participants, including the future moderator, commit the same deposit. Unfilled registration refunds deposits. Network fees are separate.

| Result with nine stakes of 2,500 CTSI                | Return before gas | Net before gas |
| ---------------------------------------------------- | ----------------: | -------------: |
| Host at settlement                                   |               900 |           +900 |
| Honest moderator after a verified game               |             2,800 |           +300 |
| Each winning wolf                                    |             9,400 |         +6,900 |
| Each winning village player, including special roles |    3,133 or 3,134 |   +633 or +634 |
| Each losing player                                   |                 0 |         −2,500 |

The host receives 4% of every stake. After the moderator’s payout the winning team shares 18,800, including players eliminated earlier. Remaining whole credits go to winners in registration order. A proven violation or timeout can forfeit the entire deposit. If one seat forfeits, the other eight split 21,600 equally. Only the configured operator can withdraw host profit. Players withdraw their own balances through vouchers.

The lobby budgets 4.8 million gas per Pack seat. At the example settings of 1 gwei and 125,000 CTSI per ETH the reserve is 600 CTSI and the minimum stake is 15,000. Gas prices can change. These settings are examples, not price quotes.

## Who wins?

- **Village** wins when both wolves are eliminated.
- **Wolves** win by eliminating either all three ordinary villagers or all three special roles (屠邊).
- **Moderator** is a registered wallet in human rooms. Its browser automatically deals cards, relays private information, resolves orders, checks victory and submits the final audit. Keep the room open and approve wallet prompts when signing manually. The moderator can read and listen to the village, but cannot send messages, speak, hunt or vote.

Check victory after resolving all casualties, including any Hunter shot. If both wolves are gone, the village wins even if the final shot also removes the last member of a village group.

| Survivors                                      | Result                                       |
| ---------------------------------------------- | -------------------------------------------- |
| Two wolves, one ordinary villager and one Seer | Continue. Both village groups still survive. |
| One wolf and all three special roles           | Wolves win. No ordinary villagers remain.    |
| One wolf and two ordinary villagers            | Wolves win. All special roles are gone.      |
| No wolves                                      | Village wins.                                |

## What the moderator tells you

| Information                                                             | Who learns it during the match                                                                                                          |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Seat names, seat count, living players, deadlines and submitted actions | Everyone. Night order contents are encrypted.                                                                                           |
| Individual role                                                         | Its owner and the moderator. The two wolves also know each other.                                                                       |
| Wolves’ attack                                                          | The wolves know their own choices. The moderator resolves them. Only the Witch still holding her antidote receives the intended target. |
| Seer’s target and result                                                | Seer and moderator                                                                                                                      |
| Potions used and remaining                                              | Witch and moderator                                                                                                                     |
| Hunter eligibility and private response                                 | Hunter and moderator. An extra death after a vote can give the role away.                                                               |
| Night casualties                                                        | Everyone learns which seats fell, in seat order. The announcement omits roles, causes and the order of deaths.                          |
| Day votes                                                               | Everyone sees each accepted vote immediately.                                                                                           |
| Roles and encrypted game actions                                        | Anyone can reconstruct them once the moderator publishes the audit key.                                                                 |

A player saying “I saved Iris” is making a claim. The game does not confirm it during discussion.

## One round, step by step

### 1. Wolves and Seer

Each wolf submits a living target. Wolves can attack themselves or each other, including a lone wolf targeting themselves. **The first valid attack in InputBox order wins.** If Ash chooses Iris and Briar chooses Elm, and Ash’s valid input reaches the game first, only Iris is attacked. The second wolf must still respond. A malformed order can invalidate the match at audit.

In a human room, both wolves can select **Join chat** during the hunt to send private text. The chat server sees the participants and timing. Wolf messages are encrypted separately from game orders and stay off-chain. In bot games humans submit before the bot batch. A shared device cannot provide the same privacy as separate wallets.

The Seer inspects one other living player and learns their side privately. A village result could mean an ordinary villager, Witch or Hunter.

### 2. Witch

You have one antidote and one poison for the entire game. Choose at most one potion per night, or pass.

- Save the intended target with the antidote. You cannot save yourself.
- Poison one other living player. The original attack still takes effect.
- After spending the antidote, you no longer learn the attack target, even if you still have poison.

If Iris is saved, everyone hears that the night was peaceful. Iris receives no confirmation. If the Witch poisons Elm instead, both Iris and Elm fall. The announcement does not identify which player was poisoned.

### 3. Hunter and dawn

A Hunter killed by the wolves may shoot one other living player or pass before dawn. Poison prevents shooting, even if the wolves also attacked the Hunter. A Hunter eliminated by a vote can shoot or pass before the victory check.

Every living seat sends an encrypted response in each window. When you have no decision the client schedules a Noop after a short random delay. Keep the game open and approve wallet prompts if signing manually. Timing can still offer clues.

### 4. Discussion and vote

First-night casualties and the player voted out get a last-words window. The standard interface allows 15 seconds before the moderator check. Later night casualties leave silently. Eliminated players can listen but cannot vote or continue speaking in village chat.

Every living player votes once, including for themselves if eligible. A tied lead triggers a runoff among the leaders. If more than three tie, a replayable draw narrows the list to three. Everyone living votes again. If the tie persists after three revotes or another cannot fit the round deadline, a deterministic draw eliminates one tied leader.

### 5. Audit and challenge

A Pack round starts with a 30-minute budget. Follow the shorter deadline shown for each action. Missing an action can interrupt the match. When the moderator publishes evidence, replay checks the deal, attack order, private reports, potion use, Hunter shots, casualties and victory calls. A false announcement can produce an invalid result. A player challenge reruns the recorded match. Chat is outside replay.

## Which rules does this version use?

Moonfall draws on the show’s [Witch and Hunter rules](https://www.youtube.com/watch?v=-mv0JdVGcGI) and [last-words rules](https://www.youtube.com/watch?v=QlvCpj-mNDI). Episodes use different casts. Moonfall keeps its eight-player cast, InputBox ordering, encrypted responses and bounded runoffs. See the [game flow chart](game-flow.html#p15) for a compact overview.
