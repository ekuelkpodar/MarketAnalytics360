# Network propagation

How a shock in one place reaches other industries and economies. This release reuses the platform's existing network engines. The regime work adds context to them; it does not add a new network model.

## What exists

| Network | Data | Engine | Where |
|---|---|---|---|
| U.S. input–output (industry ↔ commodity) | BEA 2017 benchmark use table (`io_use`) | `propagateCost` in `lib/scenarios.ts`: a price change in one product passes through cost shares for up to 40 rounds (Leontief-style price model, no substitution) | `/scenarios` (input costs), industry profile (suppliers and customers) |
| Goods trade (economy ↔ economy) | WITS/UN Comtrade bilateral trade | `marketShock` in `lib/scenarios.ts`: a fall in one economy's imports hits each partner by its export dependence; plus a one-step second-round spillover | `/links`, `/scenarios` |
| Fuel trade balance | World Bank WDI fuel exports and imports | `fuelShock` | `/scenarios` |
| Cross-border bank lending | BIS locational banking statistics | Exposure tables | `/links` |

Every result is labeled *hypothetical* and states its assumptions: fixed coefficients, no substitution, no price response, no policy response.

## How regimes connect

- Country pages show each economy's current regime (`RegimePanel`) next to its trade and bank links. The user can see whether a shock source and its partners are in the same regime.
- The industry profile shows the regime evidence beside the BEA supplier and customer links. The user can see whether an industry's main suppliers sit in regime-sensitive portfolios.

## Not implemented (roadmap)

- A regime-conditioned propagation model, in which input–output or trade elasticities differ by regime.
- Contagion through financial networks (bank lending as a shock channel, not only as exposure tables).
- Dynamic, multi-period propagation with inventories and lags.

These need regime-specific elasticities that cannot be estimated from one benchmark input–output year. They are listed in `IMPLEMENTATION_ROADMAP.md` rather than approximated.
