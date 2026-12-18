// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import { IPoolManager } from "v4-core/interfaces/IPoolManager.sol";
import { COURHook } from "../../src/COURHook.sol";

/// @notice TEST ONLY: exposes the graduation lock so tests can prove every entry point honours it.
contract COURHookHarness is COURHook {
    constructor(IPoolManager pm, address factory_, address vault_) COURHook(pm, factory_, vault_) { }

    function lockForTest(bytes32 v) external {
        _setLock(v);
    }
}
