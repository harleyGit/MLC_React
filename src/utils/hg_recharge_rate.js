const hgFenPerYuan = 100; // 接口仍使用整数分，充值只接受可整除的金额。

/** 正整数元等于基础 M 币数；不合规金额返回 null，不四舍五入。 */
export function hgRechargeBaseCoins(hgPayFen) {
  return Number.isSafeInteger(hgPayFen) && hgPayFen > 0 && hgPayFen % hgFenPerYuan === 0
    ? hgPayFen / hgFenPerYuan
    : null;
}
