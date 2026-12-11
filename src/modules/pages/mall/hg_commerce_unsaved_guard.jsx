import React from "react";
import { useBlocker } from "react-router-dom";

/** 站内导航和浏览器返回共用编辑器的未保存判定；只改变锚点时不拦截。 */
export default function HGCommerceUnsavedGuard({ hgHasUnsaved, hgMessage }) {
  const hgBlocker = useBlocker(({ currentLocation, nextLocation }) =>
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search) && hgHasUnsaved());
  React.useEffect(() => {
    if (hgBlocker.state !== "blocked") return;
    if (window.confirm(hgMessage)) hgBlocker.proceed();
    else hgBlocker.reset();
  }, [hgBlocker, hgMessage]);
  return null;
}
