import { expect } from "chai";
import { ethers } from "hardhat";
import { TokenFarm, DappToken, LPToken } from "../typechain-types";
import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";

describe("TokenFarm", function () {
  let tokenFarm: TokenFarm;
  let dappToken: DappToken;
  let lpToken: LPToken;
  let owner: HardhatEthersSigner;
  let user1: HardhatEthersSigner;
  let user2: HardhatEthersSigner;
  let user3: HardhatEthersSigner;

  const INITIAL_LP_SUPPLY = ethers.parseEther("10000"); // 10,000 LP tokens
  const REWARD_PER_BLOCK = ethers.parseEther("1"); // 1 DAPP token per block

  beforeEach(async function () {
    // Get signers
    [owner, user1, user2, user3] = await ethers.getSigners();

    // Deploy DappToken
    const DappTokenFactory = await ethers.getContractFactory("DappToken");
    dappToken = (await DappTokenFactory.deploy(owner.address)) as DappToken;
    await dappToken.waitForDeployment();

    // Deploy LPToken
    const LPTokenFactory = await ethers.getContractFactory("LPToken");
    lpToken = (await LPTokenFactory.deploy(owner.address)) as LPToken;
    await lpToken.waitForDeployment();

    // Deploy TokenFarm
    const TokenFarmFactory = await ethers.getContractFactory("TokenFarm");
    tokenFarm = (await TokenFarmFactory.deploy(
      await dappToken.getAddress(),
      await lpToken.getAddress()
    )) as TokenFarm;
    await tokenFarm.waitForDeployment();

    // Transfer DappToken ownership to TokenFarm so it can mint rewards
    await dappToken.transferOwnership(await tokenFarm.getAddress());

    // Mint LP tokens to users for testing
    await lpToken.mint(user1.address, INITIAL_LP_SUPPLY);
    await lpToken.mint(user2.address, INITIAL_LP_SUPPLY);
    await lpToken.mint(user3.address, INITIAL_LP_SUPPLY);
  });

  describe("Deployment", function () {
    it("Should set the correct name", async function () {
      expect(await tokenFarm.name()).to.equal("Proportional Token Farm");
    });

    it("Should set the correct reward per block", async function () {
      expect(await tokenFarm.REWARD_PER_BLOCK()).to.equal(REWARD_PER_BLOCK);
    });

    it("Should set the correct token addresses", async function () {
      expect(await tokenFarm.dappToken()).to.equal(await dappToken.getAddress());
      expect(await tokenFarm.lpToken()).to.equal(await lpToken.getAddress());
    });

    it("Should set the correct owner", async function () {
      expect(await tokenFarm.owner()).to.equal(owner.address);
    });

    it("Should have correct token names and symbols", async function () {
      expect(await dappToken.name()).to.equal("DApp Token");
      expect(await dappToken.symbol()).to.equal("DAPP");
      expect(await lpToken.name()).to.equal("LP Token");
      expect(await lpToken.symbol()).to.equal("LPT");
    });
  });

  describe("Bonus 3 Test Cases", function () {
    describe("1. Mint LP tokens and deposit", function () {
      it("Should allow minting LP tokens to a user and depositing them", async function () {
        const depositAmount = ethers.parseEther("100");

        // Verify user has LP tokens
        expect(await lpToken.balanceOf(user1.address)).to.equal(INITIAL_LP_SUPPLY);

        // Approve TokenFarm to spend LP tokens
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), depositAmount);

        // Deposit LP tokens
        await expect(tokenFarm.connect(user1).deposit(depositAmount))
          .to.emit(tokenFarm, "Deposit")
          .withArgs(user1.address, depositAmount);

        // Verify staking balance
        const stakerInfo = await tokenFarm.stakers(user1.address);
        expect(stakerInfo.stakingBalance).to.equal(depositAmount);
        expect(stakerInfo.isStaking).to.be.true;
        expect(stakerInfo.hasStaked).to.be.true;

        // Verify total staking balance
        expect(await tokenFarm.totalStakingBalance()).to.equal(depositAmount);

        // Verify LP tokens were transferred to contract
        expect(await lpToken.balanceOf(user1.address)).to.equal(INITIAL_LP_SUPPLY - depositAmount);
        expect(await lpToken.balanceOf(await tokenFarm.getAddress())).to.equal(depositAmount);
      });

      it("Should revert when trying to deposit 0 tokens", async function () {
        await expect(tokenFarm.connect(user1).deposit(0))
          .to.be.revertedWithCustomError(tokenFarm, "AmountMustBeGreaterThanZero");
      });

      it("Should allow multiple deposits from the same user", async function () {
        const firstDeposit = ethers.parseEther("50");
        const secondDeposit = ethers.parseEther("30");

        // Approve and make first deposit
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), firstDeposit);
        await tokenFarm.connect(user1).deposit(firstDeposit);

        // Approve and make second deposit
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), secondDeposit);
        await tokenFarm.connect(user1).deposit(secondDeposit);

        // Verify total staking balance
        const stakerInfo = await tokenFarm.stakers(user1.address);
        expect(stakerInfo.stakingBalance).to.equal(firstDeposit + secondDeposit);
      });
    });

    describe("2. Distribute rewards to all stakers", function () {
      beforeEach(async function () {
        // Setup: Multiple users deposit different amounts
        const user1Deposit = ethers.parseEther("100");
        const user2Deposit = ethers.parseEther("200");
        const user3Deposit = ethers.parseEther("300");

        // User1 deposits
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), user1Deposit);
        await tokenFarm.connect(user1).deposit(user1Deposit);

        // User2 deposits
        await lpToken.connect(user2).approve(await tokenFarm.getAddress(), user2Deposit);
        await tokenFarm.connect(user2).deposit(user2Deposit);

        // User3 deposits
        await lpToken.connect(user3).approve(await tokenFarm.getAddress(), user3Deposit);
        await tokenFarm.connect(user3).deposit(user3Deposit);
      });

      it("Should distribute rewards proportionally to all stakers", async function () {
        // Mine some blocks to generate rewards
        await ethers.provider.send("hardhat_mine", ["0x5"]); // Mine 5 blocks

        // Get initial pending rewards (should be 0 since no time passed in same block)
        const user1InfoBefore = await tokenFarm.stakers(user1.address);
        const user2InfoBefore = await tokenFarm.stakers(user2.address);
        const user3InfoBefore = await tokenFarm.stakers(user3.address);

        // Owner distributes rewards to all
        await expect(tokenFarm.connect(owner).distributeRewardsAll())
          .to.emit(tokenFarm, "RewardsDistributed");

        // Check that rewards were distributed
        const user1InfoAfter = await tokenFarm.stakers(user1.address);
        const user2InfoAfter = await tokenFarm.stakers(user2.address);
        const user3InfoAfter = await tokenFarm.stakers(user3.address);

        // Verify rewards increased (proportional to staking amounts)
        expect(user1InfoAfter.pendingRewards).to.be.greaterThan(user1InfoBefore.pendingRewards);
        expect(user2InfoAfter.pendingRewards).to.be.greaterThan(user2InfoBefore.pendingRewards);
        expect(user3InfoAfter.pendingRewards).to.be.greaterThan(user3InfoBefore.pendingRewards);

        // User3 should have the most rewards (300 tokens staked)
        // User2 should have medium rewards (200 tokens staked)  
        // User1 should have the least rewards (100 tokens staked)
        expect(user3InfoAfter.pendingRewards).to.be.greaterThan(user2InfoAfter.pendingRewards);
        expect(user2InfoAfter.pendingRewards).to.be.greaterThan(user1InfoAfter.pendingRewards);
      });

      it("Should only allow owner to distribute rewards", async function () {
        await expect(tokenFarm.connect(user1).distributeRewardsAll())
          .to.be.revertedWithCustomError(tokenFarm, "OwnableUnauthorizedAccount");
      });

      it("Should skip users who are not currently staking", async function () {
        // User1 withdraws (stops staking)
        await tokenFarm.connect(user1).withdraw();

        // Mine blocks
        await ethers.provider.send("hardhat_mine", ["0x3"]);

        // Distribute rewards
        await tokenFarm.connect(owner).distributeRewardsAll();

        // User1 should not receive new rewards since they're not staking
        const user1Info = await tokenFarm.stakers(user1.address);
        expect(user1Info.isStaking).to.be.false;
      });
    });

    describe("3. Claim rewards and verify transfers", function () {
      beforeEach(async function () {
        // Setup: User deposits and generates some rewards
        const depositAmount = ethers.parseEther("100");
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), depositAmount);
        await tokenFarm.connect(user1).deposit(depositAmount);

        // Mine blocks to generate rewards
        await ethers.provider.send("hardhat_mine", ["0x5"]);

        // Distribute rewards
        await tokenFarm.connect(owner).distributeRewardsAll();
      });

      it("Should allow user to claim rewards and transfer DAPP tokens correctly", async function () {
        // Get pending rewards
        const stakerInfo = await tokenFarm.stakers(user1.address);
        const pendingRewards = stakerInfo.pendingRewards;

        expect(pendingRewards).to.be.greaterThan(0);

        // Get initial DAPP token balance
        const initialDappBalance = await dappToken.balanceOf(user1.address);

        // Claim rewards
        await expect(tokenFarm.connect(user1).claimRewards())
          .to.emit(tokenFarm, "RewardsClaimed")
          .withArgs(user1.address, pendingRewards);

        // Verify DAPP tokens were transferred
        const finalDappBalance = await dappToken.balanceOf(user1.address);
        expect(finalDappBalance).to.equal(initialDappBalance + pendingRewards);

        // Verify pending rewards were reset
        const stakerInfoAfter = await tokenFarm.stakers(user1.address);
        expect(stakerInfoAfter.pendingRewards).to.equal(0);
      });

      it("Should revert when trying to claim with no rewards", async function () {
        // First claim all rewards
        await tokenFarm.connect(user1).claimRewards();

        // Try to claim again (should fail)
        await expect(tokenFarm.connect(user1).claimRewards())
          .to.be.revertedWithCustomError(tokenFarm, "NoRewardsToClaim");
      });

      it("Should allow claiming rewards multiple times as they accumulate", async function () {
        // First claim
        await tokenFarm.connect(user1).claimRewards();
        const firstClaimBalance = await dappToken.balanceOf(user1.address);

        // Mine more blocks and distribute
        await ethers.provider.send("hardhat_mine", ["0x3"]);
        await tokenFarm.connect(owner).distributeRewardsAll();

        // Second claim
        await tokenFarm.connect(user1).claimRewards();
        const secondClaimBalance = await dappToken.balanceOf(user1.address);

        expect(secondClaimBalance).to.be.greaterThan(firstClaimBalance);
      });
    });

    describe("4. Withdraw all LP tokens and claim pending rewards", function () {
      beforeEach(async function () {
        // Setup: User deposits tokens
        const depositAmount = ethers.parseEther("150");
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), depositAmount);
        await tokenFarm.connect(user1).deposit(depositAmount);

        // Generate rewards
        await ethers.provider.send("hardhat_mine", ["0x4"]);
        await tokenFarm.connect(owner).distributeRewardsAll();
      });

      it("Should allow user to withdraw all LP tokens and maintain pending rewards", async function () {
        const stakerInfoBefore = await tokenFarm.stakers(user1.address);
        const stakingBalance = stakerInfoBefore.stakingBalance;
        const pendingRewards = stakerInfoBefore.pendingRewards;

        expect(stakingBalance).to.be.greaterThan(0);
        expect(pendingRewards).to.be.greaterThan(0);

        // Get initial LP balance
        const initialLpBalance = await lpToken.balanceOf(user1.address);

        // Withdraw all LP tokens
        await expect(tokenFarm.connect(user1).withdraw())
          .to.emit(tokenFarm, "Withdraw")
          .withArgs(user1.address, stakingBalance);

        // Verify LP tokens were returned
        const finalLpBalance = await lpToken.balanceOf(user1.address);
        expect(finalLpBalance).to.equal(initialLpBalance + stakingBalance);

        // Verify staking state was updated
        const stakerInfoAfter = await tokenFarm.stakers(user1.address);
        expect(stakerInfoAfter.stakingBalance).to.equal(0);
        expect(stakerInfoAfter.isStaking).to.be.false;

        // Verify pending rewards are still available for claiming
        expect(stakerInfoAfter.pendingRewards).to.be.greaterThanOrEqual(pendingRewards);

        // Verify total staking balance was reduced
        expect(await tokenFarm.totalStakingBalance()).to.equal(0);
      });

      it("Should allow claiming rewards after withdrawal", async function () {
        // Withdraw LP tokens
        await tokenFarm.connect(user1).withdraw();

        // Should still be able to claim pending rewards
        const stakerInfo = await tokenFarm.stakers(user1.address);
        const pendingRewards = stakerInfo.pendingRewards;

        if (pendingRewards > 0) {
          const initialDappBalance = await dappToken.balanceOf(user1.address);

          await expect(tokenFarm.connect(user1).claimRewards())
            .to.emit(tokenFarm, "RewardsClaimed")
            .withArgs(user1.address, pendingRewards);

          const finalDappBalance = await dappToken.balanceOf(user1.address);
          expect(finalDappBalance).to.equal(initialDappBalance + pendingRewards);
        }
      });

      it("Should revert when trying to withdraw without staking", async function () {
        await expect(tokenFarm.connect(user2).withdraw())
          .to.be.revertedWithCustomError(tokenFarm, "UserNotStaking");
      });

      it("Should revert when trying to withdraw with zero balance", async function () {
        // First withdrawal
        await tokenFarm.connect(user1).withdraw();

        // Try to withdraw again
        await expect(tokenFarm.connect(user1).withdraw())
          .to.be.revertedWithCustomError(tokenFarm, "UserNotStaking");
      });

      it("Should update rewards before withdrawal", async function () {
        // Get rewards before withdrawal
        const stakerInfoBefore = await tokenFarm.stakers(user1.address);
        const rewardsBefore = stakerInfoBefore.pendingRewards;

        // Mine more blocks (rewards should increase during withdrawal)
        await ethers.provider.send("hardhat_mine", ["0x2"]);

        // Withdraw (this should update rewards first)
        await tokenFarm.connect(user1).withdraw();

        // Check that rewards were updated during withdrawal
        const stakerInfoAfter = await tokenFarm.stakers(user1.address);
        expect(stakerInfoAfter.pendingRewards).to.be.greaterThanOrEqual(rewardsBefore);
      });
    });

    describe("Edge Cases and Additional Tests", function () {
      it("Should handle multiple users with different deposit/withdraw patterns", async function () {
        const user1Deposit = ethers.parseEther("100");
        const user2Deposit = ethers.parseEther("200");

        // User1 deposits
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), user1Deposit);
        await tokenFarm.connect(user1).deposit(user1Deposit);

        // Mine blocks
        await ethers.provider.send("hardhat_mine", ["0x2"]);

        // User2 deposits (later)
        await lpToken.connect(user2).approve(await tokenFarm.getAddress(), user2Deposit);
        await tokenFarm.connect(user2).deposit(user2Deposit);

        // Mine more blocks
        await ethers.provider.send("hardhat_mine", ["0x3"]);

        // Distribute rewards
        await tokenFarm.connect(owner).distributeRewardsAll();

        // User1 should have more rewards per token since they staked earlier
        const user1Info = await tokenFarm.stakers(user1.address);
        const user2Info = await tokenFarm.stakers(user2.address);

        expect(user1Info.pendingRewards).to.be.greaterThan(0);
        expect(user2Info.pendingRewards).to.be.greaterThan(0);
      });

      it("Should maintain accurate total staking balance with multiple operations", async function () {
        const deposit1 = ethers.parseEther("100");
        const deposit2 = ethers.parseEther("150");

        // Initial deposits
        await lpToken.connect(user1).approve(await tokenFarm.getAddress(), deposit1);
        await tokenFarm.connect(user1).deposit(deposit1);

        await lpToken.connect(user2).approve(await tokenFarm.getAddress(), deposit2);
        await tokenFarm.connect(user2).deposit(deposit2);

        expect(await tokenFarm.totalStakingBalance()).to.equal(deposit1 + deposit2);

        // User1 withdraws
        await tokenFarm.connect(user1).withdraw();
        expect(await tokenFarm.totalStakingBalance()).to.equal(deposit2);

        // User2 withdraws
        await tokenFarm.connect(user2).withdraw();
        expect(await tokenFarm.totalStakingBalance()).to.equal(0);
      });
    });
  });
});
