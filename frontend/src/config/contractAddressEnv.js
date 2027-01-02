/**
 * Build-time address overrides, one STATIC read per variable (backlog B-086).
 *
 * `getContractAddress` used to build the variable name and index the environment with it. A
 * computed (or whole-object) read of Vite's env object cannot be replaced at build time, so Vite
 * inlines the ENTIRE object — every VITE_-prefixed name and value in the build environment and in
 * `.env*`, read by the app or not — into the shipped bundle. Every entry below is therefore a
 * literal member access, which Vite replaces with that one value.
 *
 * Each contract accepts two spellings, checked in this order:
 *   VITE_<NAME>_ADDRESS        e.g. VITE_ROLEMANAGER_ADDRESS
 *   VITE_<SNAKE_NAME>_ADDRESS  e.g. VITE_ROLE_MANAGER_ADDRESS
 *
 * A contract with no entry here has NO env override. Adding a contract key to `contracts.js`
 * means adding it here too; `src/test/build/contractAddressEnv.test.js` fails until you do.
 *
 * The values are functions so the read happens at call time (tests stub the env).
 */
export const CONTRACT_ADDRESS_ENV = {
  accountFactory: () =>
    import.meta.env.VITE_ACCOUNTFACTORY_ADDRESS ||
    import.meta.env.VITE_ACCOUNT_FACTORY_ADDRESS,
  backupPointerRegistry: () =>
    import.meta.env.VITE_BACKUPPOINTERREGISTRY_ADDRESS ||
    import.meta.env.VITE_BACKUP_POINTER_REGISTRY_ADDRESS,
  bridgeRouter: () =>
    import.meta.env.VITE_BRIDGEROUTER_ADDRESS ||
    import.meta.env.VITE_BRIDGE_ROUTER_ADDRESS,
  callsignRegistry: () =>
    import.meta.env.VITE_CALLSIGNREGISTRY_ADDRESS ||
    import.meta.env.VITE_CALLSIGN_REGISTRY_ADDRESS,
  chainlinkDataFeedAdapter: () =>
    import.meta.env.VITE_CHAINLINKDATAFEEDADAPTER_ADDRESS ||
    import.meta.env.VITE_CHAINLINK_DATA_FEED_ADAPTER_ADDRESS,
  chainlinkFunctionsAdapter: () =>
    import.meta.env.VITE_CHAINLINKFUNCTIONSADAPTER_ADDRESS ||
    import.meta.env.VITE_CHAINLINK_FUNCTIONS_ADAPTER_ADDRESS,
  deployer: () => import.meta.env.VITE_DEPLOYER_ADDRESS,
  entryPoint: () =>
    import.meta.env.VITE_ENTRYPOINT_ADDRESS ||
    import.meta.env.VITE_ENTRY_POINT_ADDRESS,
  externalDAORegistry: () =>
    import.meta.env.VITE_EXTERNALDAOREGISTRY_ADDRESS ||
    import.meta.env.VITE_EXTERNAL_DAOREGISTRY_ADDRESS,
  feeRouter: () =>
    import.meta.env.VITE_FEEROUTER_ADDRESS ||
    import.meta.env.VITE_FEE_ROUTER_ADDRESS,
  friendGroupMarketFactory: () =>
    import.meta.env.VITE_FRIENDGROUPMARKETFACTORY_ADDRESS ||
    import.meta.env.VITE_FRIEND_GROUP_MARKET_FACTORY_ADDRESS,
  fundingPoolFactory: () =>
    import.meta.env.VITE_FUNDINGPOOLFACTORY_ADDRESS ||
    import.meta.env.VITE_FUNDING_POOL_FACTORY_ADDRESS,
  hashPerp: () => import.meta.env.VITE_HASHPERP_ADDRESS || import.meta.env.VITE_HASH_PERP_ADDRESS,
  hashPerpAccountFactory: () =>
    import.meta.env.VITE_HASHPERPACCOUNTFACTORY_ADDRESS ||
    import.meta.env.VITE_HASH_PERP_ACCOUNT_FACTORY_ADDRESS,
  hashPerpAccountFactoryImpl: () =>
    import.meta.env.VITE_HASHPERPACCOUNTFACTORYIMPL_ADDRESS ||
    import.meta.env.VITE_HASH_PERP_ACCOUNT_FACTORY_IMPL_ADDRESS,
  hashPerpAccountImpl: () =>
    import.meta.env.VITE_HASHPERPACCOUNTIMPL_ADDRESS ||
    import.meta.env.VITE_HASH_PERP_ACCOUNT_IMPL_ADDRESS,
  keyRegistry: () =>
    import.meta.env.VITE_KEYREGISTRY_ADDRESS ||
    import.meta.env.VITE_KEY_REGISTRY_ADDRESS,
  liquidityRouter: () =>
    import.meta.env.VITE_LIQUIDITYROUTER_ADDRESS ||
    import.meta.env.VITE_LIQUIDITY_ROUTER_ADDRESS,
  membershipManager: () =>
    import.meta.env.VITE_MEMBERSHIPMANAGER_ADDRESS ||
    import.meta.env.VITE_MEMBERSHIP_MANAGER_ADDRESS,
  membershipVoucher: () =>
    import.meta.env.VITE_MEMBERSHIPVOUCHER_ADDRESS ||
    import.meta.env.VITE_MEMBERSHIP_VOUCHER_ADDRESS,
  miniAppRegistry: () =>
    import.meta.env.VITE_MINIAPPREGISTRY_ADDRESS ||
    import.meta.env.VITE_MINI_APP_REGISTRY_ADDRESS,
  nullifierRegistry: () =>
    import.meta.env.VITE_NULLIFIERREGISTRY_ADDRESS ||
    import.meta.env.VITE_NULLIFIER_REGISTRY_ADDRESS,
  paymentProcessor: () =>
    import.meta.env.VITE_PAYMENTPROCESSOR_ADDRESS ||
    import.meta.env.VITE_PAYMENT_PROCESSOR_ADDRESS,
  paymentToken: () =>
    import.meta.env.VITE_PAYMENTTOKEN_ADDRESS ||
    import.meta.env.VITE_PAYMENT_TOKEN_ADDRESS,
  policyGuardSetup: () =>
    import.meta.env.VITE_POLICYGUARDSETUP_ADDRESS ||
    import.meta.env.VITE_POLICY_GUARD_SETUP_ADDRESS,
  polymarketAdapter: () =>
    import.meta.env.VITE_POLYMARKETADAPTER_ADDRESS ||
    import.meta.env.VITE_POLYMARKET_ADAPTER_ADDRESS,
  roleManager: () =>
    import.meta.env.VITE_ROLEMANAGER_ADDRESS ||
    import.meta.env.VITE_ROLE_MANAGER_ADDRESS,
  safePolicyGuard: () =>
    import.meta.env.VITE_SAFEPOLICYGUARD_ADDRESS ||
    import.meta.env.VITE_SAFE_POLICY_GUARD_ADDRESS,
  safePolicyGuardV2: () =>
    import.meta.env.VITE_SAFEPOLICYGUARDV2_ADDRESS ||
    import.meta.env.VITE_SAFE_POLICY_GUARD_V2_ADDRESS,
  safeProposalHub: () =>
    import.meta.env.VITE_SAFEPROPOSALHUB_ADDRESS ||
    import.meta.env.VITE_SAFE_PROPOSAL_HUB_ADDRESS,
  sanctionsGuard: () =>
    import.meta.env.VITE_SANCTIONSGUARD_ADDRESS ||
    import.meta.env.VITE_SANCTIONS_GUARD_ADDRESS,
  stakingRouter: () =>
    import.meta.env.VITE_STAKINGROUTER_ADDRESS ||
    import.meta.env.VITE_STAKING_ROUTER_ADDRESS,
  standardDaoFactory: () =>
    import.meta.env.VITE_STANDARDDAOFACTORY_ADDRESS ||
    import.meta.env.VITE_STANDARD_DAO_FACTORY_ADDRESS,
  tierRegistry: () =>
    import.meta.env.VITE_TIERREGISTRY_ADDRESS ||
    import.meta.env.VITE_TIER_REGISTRY_ADDRESS,
  tieredRoleManager: () =>
    import.meta.env.VITE_TIEREDROLEMANAGER_ADDRESS ||
    import.meta.env.VITE_TIERED_ROLE_MANAGER_ADDRESS,
  tokenFactory: () =>
    import.meta.env.VITE_TOKENFACTORY_ADDRESS ||
    import.meta.env.VITE_TOKEN_FACTORY_ADDRESS,
  treasury: () => import.meta.env.VITE_TREASURY_ADDRESS,
  umaAdapter: () =>
    import.meta.env.VITE_UMAADAPTER_ADDRESS ||
    import.meta.env.VITE_UMA_ADAPTER_ADDRESS,
  verifyingPaymaster: () =>
    import.meta.env.VITE_VERIFYINGPAYMASTER_ADDRESS ||
    import.meta.env.VITE_VERIFYING_PAYMASTER_ADDRESS,
  voucherBatchMinter: () =>
    import.meta.env.VITE_VOUCHERBATCHMINTER_ADDRESS ||
    import.meta.env.VITE_VOUCHER_BATCH_MINTER_ADDRESS,
  wagerPoolFactory: () =>
    import.meta.env.VITE_WAGERPOOLFACTORY_ADDRESS ||
    import.meta.env.VITE_WAGER_POOL_FACTORY_ADDRESS,
  wagerRegistry: () =>
    import.meta.env.VITE_WAGERREGISTRY_ADDRESS ||
    import.meta.env.VITE_WAGER_REGISTRY_ADDRESS,
  wmatic: () => import.meta.env.VITE_WMATIC_ADDRESS,
  zkKeyManager: () =>
    import.meta.env.VITE_ZKKEYMANAGER_ADDRESS ||
    import.meta.env.VITE_ZK_KEY_MANAGER_ADDRESS,
}

/**
 * The env override for a contract, or undefined when none is set.
 * @param {string} contractName
 * @returns {string|undefined}
 */
export function contractAddressFromEnv(contractName) {
  if (!Object.hasOwn(CONTRACT_ADDRESS_ENV, contractName)) return undefined
  return CONTRACT_ADDRESS_ENV[contractName]() || undefined
}
