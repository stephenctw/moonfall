// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Disposable local Anvil token. No value and no privileged minting.
contract MockCTSI {
    string public constant name = "Moonfall test CTSI";
    string public constant symbol = "mCTSI";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) private claimed;
    event Transfer(address indexed from, address indexed to, uint256 amount);
    event Approval(address indexed owner, address indexed spender, uint256 amount);

    constructor() {
        require(block.chainid == 31337);
    }

    function faucet() external {
        require(!claimed[msg.sender]);
        claimed[msg.sender] = true;
        totalSupply += 100_000 ether;
        balanceOf[msg.sender] += 100_000 ether;
        emit Transfer(address(0), msg.sender, 100_000 ether);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        return move(from, to, amount);
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        return move(msg.sender, to, amount);
    }

    function move(address from, address to, uint256 amount) private returns (bool) {
        require(to != address(0));
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
        return true;
    }
}
