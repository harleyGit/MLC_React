import { hgScanSourceKeys } from "./hg_scan_vm.js";

const hgDatabase = "hg.scan.drafts";
const hgMaxDrafts = 8; // 每个本机身份最多留 8 份草稿，不驱逐已有原件。

/** 打开扫描私有数据库；索引与大 Blob 分开，列出草稿不加载图片。 */
export function hgOpenScanDrafts() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(hgDatabase, 2);
    let blocked = false;
    open.onupgradeneeded = ({ oldVersion }) => {
      const db = open.result;
      if (oldVersion < 1) {
        db.createObjectStore("documents", { keyPath: ["scope", "id"] }).createIndex("scope", "scope");
        db.createObjectStore("sources", { keyPath: ["scope", "id", "pageId"] }).createIndex("document", ["scope", "id"]);
      }
      if (oldVersion < 2) db.createObjectStore("settings");
    };
    open.onblocked = () => {
      blocked = true;
      reject(new Error("草稿库被另一个标签页占用，请关闭旧扫描页后重试。"));
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      if (blocked) db.close();
      else resolve(db);
    };
  });
}

/** 在离线 Worker 自检通过后，原子切换浏览器档案的已验证构建索引。 */
export function hgRecordScanBuild(db, id) {
  return hgDraftTransaction(db, ["settings"], "readwrite", (tx) =>
    hgIDBResult(tx.objectStore("settings").put(id, "activeBuild")));
}

/** 云端凭据不落盘。仅保存需恢复或清理的短期作业和上传 UUID，并绑定本地档案。 */
export function hgScanCloudReceipt(db, scope, receipt, expected = "") {
  const key = ["scanCloudReceipt", scope];
  const read = receipt === undefined;
  return hgDraftTransaction(db, ["settings"], read ? "readonly" : "readwrite", async (tx) => {
    const store = tx.objectStore("settings");
    const current = await hgIDBResult(store.get(key));
    if (read) return current;
    if (current?.key !== undefined && current.key !== (receipt?.key || expected) && current.expires > Date.now()) {
      throw new Error("另一标签页有本机云端回执，请先恢复或清除该批副本。");
    }
    if (current?.key === receipt?.key && current?.cleanup && receipt && !receipt.cleanup) {
      throw new Error("此批已请求删除，不能用迟到的任务回执恢复。");
    }
    return hgIDBResult(receipt ? store.put(receipt, key) : store.delete(key));
  });
}

const hgIDBResult = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** 等到事务真正提交才返回；调用方仅据此显示“已存本机”。 */
async function hgDraftTransaction(db, storeNames, mode, action) {
  const tx = db.transaction(storeNames, mode);
  const finished = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error("草稿事务未提交。"));
  });
  void finished.catch(() => {}); // action 先失败时也消费事务异步失败。
  try {
    const result = await action(tx);
    await finished;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* 已自动终止或提交。 */ }
    throw error;
  }
}

/** 按本机身份列出更新时间倒序的有界清单。 */
export function hgListScanDrafts(db, scope) {
  return hgDraftTransaction(db, ["documents"], "readonly", async (tx) => {
    const rows = await hgIDBResult(tx.objectStore("documents").index("scope").getAll(IDBKeyRange.only(scope)));
    return rows.sort((a, b) => b.updated - a.updated).map(({ id, updated, history }) => ({ id, updated, pages: history.pages.length }));
  });
}

/** 同一快照读参数与原件；缺少原件时不默默跳过页面。 */
export function hgReadScanDraft(db, scope, id) {
  return hgDraftTransaction(db, ["documents", "sources"], "readonly", async (tx) => {
    const record = await hgIDBResult(tx.objectStore("documents").get([scope, id]));
    if (!record) throw new Error("草稿已在其他标签页移除。");
    const store = tx.objectStore("sources");
    // Safari 17.4 重开时索引 getAll 可能返回零字节 File；同一事务按原件主键读取可取到完整字节。
    const rows = await Promise.all([...hgScanSourceKeys(record.history)].map((pageId) =>
      hgIDBResult(store.get([scope, id, pageId]))));
    if (rows.some((row) => !row?.blob?.size)) throw new Error("草稿存在缺失的原件，无法恢复。");
    const sources = new Map(rows.map((row) => [row.pageId, { blob: row.blob, thumbnail: row.thumbnail }]));
    return { record, sources };
  });
}

/** 新 Blob、页序与修订原子提交；expected 始终为调用者实际读到的版本。 */
export function hgSaveScanDraft(db, scope, id, expected, history, sources) {
  return hgDraftTransaction(db, ["documents", "sources"], "readwrite", async (tx) => {
    const documents = tx.objectStore("documents");
    const originals = tx.objectStore("sources");
    const key = [scope, id];
    const [record, keys, count] = await Promise.all([
      hgIDBResult(documents.get(key)),
      hgIDBResult(originals.index("document").getAllKeys(IDBKeyRange.only(key))),
      hgIDBResult(documents.index("scope").count(IDBKeyRange.only(scope))),
    ]);
    if ((record?.version ?? 0) !== expected) throw new DOMException("另一标签页已修改或清除这份草稿，可另存本机副本。", "ScanDraftConflict");
    if (!record && count >= hgMaxDrafts) throw new Error("本机草稿已满，请先导出并清理旧草稿。");
    const wanted = hgScanSourceKeys(history);
    const present = new Set(keys.map((item) => item[2]));
    for (const pageId of wanted) {
      if (present.has(pageId)) continue;
      const source = sources.get(pageId);
      if (!source?.blob?.size) throw new Error("没有收到完整原件，草稿未写入。");
      originals.put({ scope, id, pageId, ...source });
    }
    for (const pageId of present) if (!wanted.has(pageId)) originals.delete([scope, id, pageId]);
    const updated = Date.now();
    const version = expected + 1;
    documents.put({ scope, id, version, updated, history });
    return { version, updated };
  });
}

/** 只清除当前身份的指定/全部草稿。其余标签页的旧版本无法重写已删除的记录。 */
export function hgDeleteScanDrafts(db, scope, id) {
  return hgDraftTransaction(db, ["documents", "sources"], "readwrite", async (tx) => {
    const documents = tx.objectStore("documents");
    const sources = tx.objectStore("sources");
    const keys = id ? [[scope, id]] : await hgIDBResult(documents.index("scope").getAllKeys(IDBKeyRange.only(scope)));
    const sourceKeys = await Promise.all(keys.map((key) => hgIDBResult(sources.index("document").getAllKeys(IDBKeyRange.only(key)))));
    for (const key of sourceKeys.flat()) sources.delete(key);
    for (const key of keys) documents.delete(key);
  });
}
