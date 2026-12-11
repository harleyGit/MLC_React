import React from "react";
import { useBlocker } from "react-router-dom";

/** 站内导航和浏览器返回复用发布工作台的未保存判定；只改变锚点时不拦截。 */
export default function HGPublishLeaveGuard({ hgHasUnsaved }) {
  const hgBlocker = useBlocker(({ currentLocation, nextLocation }) =>
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search) && hgHasUnsaved());
  React.useEffect(() => {
    if (hgBlocker.state !== "blocked") return;
    if (window.confirm("尚有未保存的工作稿输入或本地素材。是否离开？")) hgBlocker.proceed();
    else hgBlocker.reset();
  }, [hgBlocker]);
  return null;
}
