# Build script/config/elysium-pairs.json from a depth survey (app/scripts/ely-depth.mjs output).
# Picks, per asset, the v4 pool (vs native HYPE or USDC) with the highest STABLE depth = the minimum
# depth seen across all given surveys (a large LP moves between hookless pools within hours).
# usage: python script/elysium/gen-pairs.py survey1.json [survey2.json ...]   (latest survey last)
import json, sys
surveys = [json.load(open(f)) for f in sys.argv[1:]]
d = surveys[-1]
stable = {}
for sv in surveys:
    for r in sv["rows"]:
        stable[r["poolId"]] = min(stable.get(r["poolId"], r["depthUsd"]), r["depthUsd"])
for r in d["rows"]:
    r["latestDepthUsd"] = r["depthUsd"]
    r["depthUsd"] = stable.get(r["poolId"], 0) if all(any(x["poolId"] == r["poolId"] for x in sv["rows"]) for sv in surveys) else 0
A = {"KNTQ":"0xe45a355d9e9cad2ad85f2d03e3ee3102a036acf0","wNVDAx":"0x11265018bf2d5a99fb71efae73ad670203c1df44","wSPYx":"0x437c847644ff22cbcf0ea56896aa25504aad93b4","wQQQx":"0x9039ebd84ee2a0e198eb265e692390762995872c",
"EQQQQ":"0x6c4a8a4712c8deb7d14b97a35c6e96d2e83ae1b7","EQSPY":"0xacc8303c19a7d686339304405e0519fc14f90b87","EQNVDA":"0x5ceff5c7316067b81b537a9ae011d6882f0a558a","EQTSLA":"0x7559191f12413d122493fe43de6d0b4544c6579f",
"EQAAPL":"0x60f8bf68d4b85cb9079fe68742edad328d35f004","EQGOOG":"0x3adb8e7a4eda0a1581b59aa168aa5dbcb2880f51","EQMETA":"0x6a62e27ea23a933990e3b444cc23809314e9991b","EQMSFT":"0x05a297057bc92cea0259d87901a65284e2e32026",
"EQAMZN":"0xa98485140bc6d87c74b5fd59d11f086221cef0bc","EQMU":"0x85854e22a602fff395240d0739d42e51f542018a","EQSPCX":"0x8264c91cedfe6cc078116083d5a3e198c16b1898","EQANT":"0x529f5b123d6782f0a09f59587bc87d86adc65652"}
Q = {"HYPE":"0x0000000000000000000000000000000000000000","USDC":"0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65"}
def dec(a): return d["decimals"].get(a) or d["decimals"].get(a.lower()) or 18
routes = []
h = max([r for r in d["rows"] if r["asset"] == "HYPE" and r["quote"] == "USDC"], key=lambda r: r["depthUsd"])
routes.append(dict(symbol="WHYPE", asset="0xba876237b0f021a6c6d852d6c26e107997cc5e81", decimals=18, poolId=h["poolId"], quote=Q["USDC"], quoteSymbol="USDC", assetIs0=True, fee=h["fee"], tickSpacing=h["ts"], hooks=h["hooks"], depthUsd=h["depthUsd"], priceUsd=round(h["priceUsd"], 6)))
for s, a in A.items():
    b = max([r for r in d["rows"] if r["asset"] == s and r["quote"] in Q], key=lambda r: r["depthUsd"])
    routes.append(dict(symbol=s, asset=a, decimals=dec(a), poolId=b["poolId"], quote=Q[b["quote"]], quoteSymbol=b["quote"], assetIs0=b["assetIs0"], fee=b["fee"], tickSpacing=b["ts"], hooks=b["hooks"], depthUsd=b["depthUsd"], priceUsd=round(b["priceUsd"], 6)))
# secondary pool (cross-check): the next pool of the same asset (vs HYPE or USDC, or WHYPE's own
# hooked USDC pool) whose STABLE depth is >= $5K; none otherwise
for r in routes:
    sym = "HYPE" if r["symbol"] == "WHYPE" else r["symbol"]
    cands = [x for x in d["rows"] if x["poolId"] != r["poolId"] and x["depthUsd"] >= 5000 and (
        (x["asset"] == r["symbol"] and x["quote"] in Q) or (r["symbol"] == "WHYPE" and x["asset"] == "WHYPE" and x["quote"] == "USDC"))]
    b = max(cands, key=lambda x: x["depthUsd"]) if cands else None
    r["secondary"] = None if not b else dict(poolId=b["poolId"], quote=Q[b["quote"]], quoteSymbol=b["quote"], assetIs0=b["assetIs0"], fee=b["fee"], tickSpacing=b["ts"], hooks=b["hooks"], depthUsd=b["depthUsd"], assetIsNative=(b["asset"] == "HYPE"))
    r["maxDevBps"] = 300
json.dump({"chainId": 99901, "generatedFrom": sys.argv[1:], "note": "v4 SPOT pricing (no keeper). primary = pool with the highest MINIMUM depth across surveys (stable liquidity) per asset vs native HYPE or USDC; depthUsd = that minimum; owner can re-route with setV4Route", "routes": routes}, open("script/config/elysium-pairs.json", "w"), indent=1)
for r in routes: print(f"{r['symbol']:7} {r['quoteSymbol']:4} fee={r['fee']:<8} depth=${r['depthUsd']:>10,} px=${r['priceUsd']}  2nd: " + (f"{r['secondary']['quoteSymbol']} fee={r['secondary']['fee']} depth=${r['secondary']['depthUsd']:,}" if r['secondary'] else '-'))
