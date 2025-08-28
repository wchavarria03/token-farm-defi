// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

import "./DappToken.sol";
import "./LPToken.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title Proportional Token Farm
 * @notice Una granja de staking donde las recompensas se distribuyen proporcionalmente al total stakeado.
 */
contract TokenFarm is Ownable, ReentrancyGuard {
    //
    // Errores personalizados
    //
    error AmountMustBeGreaterThanZero();
    error UserNotStaking();
    error BalanceMustBeGreaterThanZero();
    error NoRewardsToClaim();

    //
    // Variables de estado
    //
    string public name = "Proportional Token Farm";
    DappToken public dappToken;
    LPToken public lpToken;

    uint256 public constant REWARD_PER_BLOCK = 1e18; // Recompensa por bloque (total para todos los usuarios)
    uint256 public totalStakingBalance; // Total de tokens en staking

    struct Staker {
        uint256 stakingBalance; // balance de staking del usuario
        uint256 lastCheckpoint; // último checkpoint del usuario
        uint256 pendingRewards; // recompensas pendientes del usuario
        bool hasStaked; // true si el usuario ha hecho staking, false si no
        bool isStaking; // true si el usuario está haciendo staking, false si no
    }
    mapping(address => Staker) public stakers;
    address[] public stakersList; // Array to track all stakers

    // Eventos
    event Deposit(address indexed user, uint256 amount);
    event Withdraw(address indexed user, uint256 amount);
    event RewardsClaimed(address indexed user, uint256 amount);
    event RewardsDistributed(uint256 totalAmount);

    // Constructor
    constructor(DappToken _dappToken, LPToken _lpToken) Ownable(msg.sender) {
        dappToken = _dappToken;
        lpToken = _lpToken;
    }

    /**
     * @notice Deposita tokens LP para staking.
     * @param _amount Cantidad de tokens LP a depositar.
     */
    function deposit(uint256 _amount) external nonReentrant {
        // Verificar que _amount sea mayor a 0.
        if (_amount == 0) revert AmountMustBeGreaterThanZero();

        // Transferir tokens LP del usuario a este contrato.
        lpToken.transferFrom(msg.sender, address(this), _amount);

        // Actualizar el balance de staking del usuario en stakingBalance.
        stakers[msg.sender].stakingBalance += _amount;

        // Incrementar totalStakingBalance con _amount.
        totalStakingBalance += _amount;
        // Si el usuario nunca ha hecho staking antes, agregarlo al array stakers y marcar hasStaked como true.
        if(!stakers[msg.sender].hasStaked) {
            stakers[msg.sender].hasStaked = true;
            stakersList.push(msg.sender);
        }

        // Actualizar isStaking del usuario a true.
        stakers[msg.sender].isStaking = true;
        // Si checkpoints del usuario está vacío, inicializarlo con el número de bloque actual.
        if (stakers[msg.sender].lastCheckpoint == 0) {
            stakers[msg.sender].lastCheckpoint = block.number;
        }
        // Llamar a distributeRewards para calcular y actualizar las recompensas pendientes.
        distributeRewards(msg.sender);

        // Emitir un evento de depósito.
        emit Deposit(msg.sender, _amount);
    }

    /**
     * @notice Retira todos los tokens LP en staking.
     */
    function withdraw() external nonReentrant {
        // Verificar que el usuario está haciendo staking (isStaking == true).
        if (!stakers[msg.sender].isStaking) revert UserNotStaking();

        // Obtener el balance de staking del usuario.
        uint256 balance = stakers[msg.sender].stakingBalance;

        // Verificar que el balance de staking sea mayor a 0.
        if (balance == 0) revert BalanceMustBeGreaterThanZero();

        // Llamar a distributeRewards para calcular y actualizar las recompensas pendientes antes de restablecer el balance.
        distributeRewards(msg.sender);

        // Restablecer stakingBalance del usuario a 0.
        stakers[msg.sender].stakingBalance = 0;
        // Reducir totalStakingBalance en el balance que se está retirando.
        totalStakingBalance -= balance;
        // Actualizar isStaking del usuario a false.
        stakers[msg.sender].isStaking = false;
        // Transferir los tokens LP de vuelta al usuario.
        lpToken.transfer(msg.sender, balance);

        // Emitir un evento de retiro.
        emit Withdraw(msg.sender, balance);
    }

    /**
     * @notice Reclama recompensas pendientes.
     */
    function claimRewards() external nonReentrant {
        // Obtener el monto de recompensas pendientes del usuario desde pendingRewards.
        uint256 pendingAmount = stakers[msg.sender].pendingRewards;
        // Verificar que el monto de recompensas pendientes sea mayor a 0.
        if (pendingAmount == 0) revert NoRewardsToClaim();
        // Restablecer las recompensas pendientes del usuario a 0.
        stakers[msg.sender].pendingRewards = 0;
        // Llamar a la función de acuñación (mint) en el contrato DappToken para transferir las recompensas al usuario.
        dappToken.mint(msg.sender, pendingAmount);

        // Emitir un evento de reclamo de recompensas.
        emit RewardsClaimed(msg.sender, pendingAmount);
    }

    /**
     * @notice Distribuye recompensas a todos los usuarios en staking.
     */
    function distributeRewardsAll() external onlyOwner {
        // Iterar sobre todos los usuarios en staking almacenados en el array stakersList.
        uint256 stakersLength = stakersList.length;
        for (uint256 i = 0; i < stakersLength; i++) {
            address staker = stakersList[i];
            // Para cada usuario, si están haciendo staking (isStaking == true), llamar a distributeRewards.
            if (stakers[staker].isStaking) {
                distributeRewards(staker);
            }
        }

        // Emitir un evento indicando que las recompensas han sido distribuidas.
        emit RewardsDistributed(totalStakingBalance);
    }

    /**
     * @notice Calcula y distribuye las recompensas proporcionalmente al staking total.
     * @dev La función toma en cuenta el porcentaje de tokens que cada usuario tiene en staking con respecto
     *      al total de tokens en staking (`totalStakingBalance`).
     *
     * Funcionamiento:
     * 1. Se calcula la cantidad de bloques transcurridos desde el último checkpoint del usuario.
     * 2. Se calcula la participación proporcional del usuario:
     *    share = stakingBalance[beneficiary] / totalStakingBalance
     * 3. Las recompensas para el usuario se determinan multiplicando su participación proporcional
     *    por las recompensas por bloque (`REWARD_PER_BLOCK`) y los bloques transcurridos:
     *    reward = REWARD_PER_BLOCK * blocksPassed * share
     * 4. Se acumulan las recompensas calculadas en `pendingRewards[beneficiary]`.
     * 5. Se actualiza el checkpoint del usuario al bloque actual.
     *
     * Ejemplo Práctico:
     * - Supongamos que:
     *    Usuario A ha stakeado 100 tokens.
     *    Usuario B ha stakeado 300 tokens.
     *    Total de staking (`totalStakingBalance`) = 400 tokens.
     *    `REWARD_PER_BLOCK` = 1e18 (1 token total por bloque).
     *    Han transcurrido 10 bloques desde el último checkpoint.
     *
     * Cálculo:
     * - Participación de Usuario A:
     *   shareA = 100 / 400 = 0.25 (25%)
     *   rewardA = 1e18 * 10 * 0.25 = 2.5e18 (2.5 tokens).
     *
     * - Participación de Usuario B:
     *   shareB = 300 / 400 = 0.75 (75%)
     *   rewardB = 1e18 * 10 * 0.75 = 7.5e18 (7.5 tokens).
     *
     * Resultado:
     * - Usuario A acumula 2.5e18 en `pendingRewards`.
     * - Usuario B acumula 7.5e18 en `pendingRewards`.
     *
     * Nota:
     * Este sistema asegura que las recompensas se distribuyan proporcionalmente y de manera justa
     * entre todos los usuarios en función de su contribución al staking total.
     */
    function distributeRewards(address beneficiary) private {
        // Obtener el último checkpoint del usuario desde checkpoints.
        uint256 lastCheckpoint = stakers[beneficiary].lastCheckpoint;

        // Verificar que el número de bloque actual sea mayor al checkpoint y que totalStakingBalance sea mayor a 0.
        if (block.number <= lastCheckpoint || totalStakingBalance == 0) {
            return;
        }

        // Calcular la cantidad de bloques transcurridos desde el último checkpoint.
        uint256 blocksPassed = block.number - lastCheckpoint;

        // Calcular la proporción del staking del usuario en relación al total staking (stakingBalance[beneficiary] / totalStakingBalance).
        // Nota: Para mantener precisión, guardamos el numerador sin dividir aún
        uint256 stakingPercentage = stakers[beneficiary].stakingBalance;

        // Calcular las recompensas del usuario multiplicando la proporción por REWARD_PER_BLOCK y los bloques transcurridos.
        uint256 reward = (stakingPercentage * REWARD_PER_BLOCK * blocksPassed) / totalStakingBalance;

        // Actualizar las recompensas pendientes del usuario en pendingRewards.
        stakers[beneficiary].pendingRewards += reward;

        // Actualizar el checkpoint del usuario al bloque actual.
        stakers[beneficiary].lastCheckpoint = block.number;
    }
}