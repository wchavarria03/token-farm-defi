import { HardhatRuntimeEnvironment } from "hardhat/types";
import { DeployFunction } from "hardhat-deploy/types";
import { Contract } from "ethers";

/**
 * Deploys the TokenFarm ecosystem contracts:
 * 1. DappToken (reward token)
 * 2. LPToken (staking token) 
 * 3. TokenFarm (main staking contract)
 *
 * @param hre HardhatRuntimeEnvironment object.
 */
const deployTokenFarm: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  console.log("🚀 Deploying TokenFarm ecosystem...");

  // 1. Deploy DappToken (reward token)
  console.log("📝 Deploying DappToken...");
  const dappTokenDeployment = await deploy("DappToken", {
    from: deployer,
    args: [deployer], // initialOwner
    log: true,
    autoMine: true,
  });

  // 2. Deploy LPToken (staking token)
  console.log("📝 Deploying LPToken...");
  const lpTokenDeployment = await deploy("LPToken", {
    from: deployer,
    args: [deployer], // initialOwner
    log: true,
    autoMine: true,
  });

  // 3. Deploy TokenFarm (main contract)
  console.log("📝 Deploying TokenFarm...");
  const tokenFarmDeployment = await deploy("TokenFarm", {
    from: deployer,
    args: [dappTokenDeployment.address, lpTokenDeployment.address],
    log: true,
    autoMine: true,
  });

  // Get deployed contracts for interaction
  const dappToken = await hre.ethers.getContract<Contract>("DappToken", deployer);
  const lpToken = await hre.ethers.getContract<Contract>("LPToken", deployer);
  const tokenFarm = await hre.ethers.getContract<Contract>("TokenFarm", deployer);

  console.log("🎯 Setting up contract permissions...");

  // Transfer ownership of DappToken to TokenFarm so it can mint rewards
  console.log("📋 Transferring DappToken ownership to TokenFarm...");
  await dappToken.transferOwnership(tokenFarmDeployment.address);

  // Mint some LP tokens to the deployer for testing
  console.log("💰 Minting test LP tokens to deployer...");
  const testAmount = hre.ethers.parseEther("1000"); // 1000 LP tokens
  await lpToken.mint(deployer, testAmount);

  console.log("✅ TokenFarm ecosystem deployed successfully!");
  console.log("📊 Contract addresses:");
  console.log(`   DappToken: ${dappTokenDeployment.address}`);
  console.log(`   LPToken: ${lpTokenDeployment.address}`);
  console.log(`   TokenFarm: ${tokenFarmDeployment.address}`);
  console.log("📈 TokenFarm name:", await tokenFarm.name());
  console.log("💎 LP Token balance of deployer:", hre.ethers.formatEther(await lpToken.balanceOf(deployer)));
};

export default deployTokenFarm;

// Tags are useful if you have multiple deploy files and only want to run one of them.
// e.g. yarn deploy --tags TokenFarm
deployTokenFarm.tags = ["TokenFarm", "DappToken", "LPToken"];
