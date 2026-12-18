import React from "react";
import HGModalPage from "../hg_modal/hg_modal_page";
import { withResponsive } from "../../modules/hg_responsive/hg_responsive_hooks";
import styles from "./hg_layout.module.css";

/** 筛选、规格等行内控件在手机移入同一套弹层；表单的值由业务页持有。 */
class HGAdaptiveFilter extends React.Component {
  state = { open: false }; // 初始收起，切换为桌面视图时关闭浮层。
  trigger = React.createRef(); // Safari 触屏点按后，关闭时归还焦点。

  componentDidUpdate(previous) {
    if (previous.responsive && !this.props.responsive && this.state.open) this.close();
  }

  /** 只改变展示，不代替业务表单提交。 */
  close = () => this.setState({ open: false });

  render() {
    const { children, title, buttonLabel = title, responsive } = this.props; // title 为弹层名称；buttonLabel 可展示当前选择。
    if (!responsive) return children;
    return <>
      <button ref={this.trigger} className={styles.filterTrigger} type="button" aria-haspopup="dialog" aria-expanded={this.state.open}
        onClick={() => this.setState({ open: true })}>{buttonLabel}</button>
      <HGModalPage visible={this.state.open} title={title} onClose={this.close} onOk={this.close} okText="完成"
        returnFocus={this.trigger.current}>
        {children}
      </HGModalPage>
    </>;
  }
}

const HGResponsiveFilter = withResponsive(HGAdaptiveFilter, (snapshot) => snapshot.isMobile);
export default HGResponsiveFilter;
