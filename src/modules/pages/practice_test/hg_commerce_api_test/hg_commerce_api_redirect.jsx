import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";

/** 兼容商品详情、购物车及旧书签，保留商品参数并替换旧历史项。 */
export default function HGCommerceApiRedirect() {
  const { search } = useLocation(); // 原入口携带商品、规格、数量及商品类型。
  const hgQuery = new URLSearchParams(search); // 旧地址中的菜单值不能覆盖目标页。
  hgQuery.set("menu", "commerce_api_test");
  return <Navigate replace to={`${ROUTE_PATH.TEST_MODULE}?${hgQuery}`} />;
}
