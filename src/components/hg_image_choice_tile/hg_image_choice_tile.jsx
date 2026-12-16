import HGIconPage from "../hg_icon/hg_icon_page.jsx";
import styles from "./hg_image_choice_tile.module.css";

/** 方形选图入口。传入已选缩略图时用蒙层提示可重新选择，点击始终转交调用者。 */
export default function HGImageChoiceTile({ children, label, onClick }) {
  const hgSelected = Boolean(children); // 无内容时显示蓝色虚线和加号。
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className={`${styles.tile} ${hgSelected ? styles.selected : ""}`}>
      {children}
      <span className={styles.action} aria-hidden="true">
        <HGIconPage type="plus" className={styles.icon} />
      </span>
    </button>
  );
}
