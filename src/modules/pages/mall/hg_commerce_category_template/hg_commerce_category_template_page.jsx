import React from "react";
import { Link } from "react-router-dom";
import { ROUTE_PATH } from "../../../../components/hg_navigation/hg_route_path.jsx";
import { hgBuildSubMenuUrl } from "../../../../components/hg_navigation/hg_sub_nav.js";
import HGSteps from "../../../../components/hg_steps/hg_steps.jsx";
import HGTablePage from "../../../../components/hg_table/hg_table_page.jsx";
import { hgEvaluateAccess } from "../../../iam/hg_access_evaluator.js";
import { HGIAMContext } from "../../../iam/hg_iam_provider.jsx";
import { HG_PERMISSIONS } from "../../../iam/hg_permission_codes.js";
import { hgAttributeTypeLabels } from "../hg_commerce_attribute_editor/hg_commerce_attribute_form.js";
import styles from "../hg_commerce_studio.module.css";
import HGCommerceUnsavedGuard from "../hg_commerce_unsaved_guard.jsx";
import editor from "./hg_commerce_category_template.module.css";
import HGCommerceCategoryTemplateVM from "./hg_commerce_category_template_vm.js";
import HGCommerceTemplateConfig from "./hg_commerce_template_config.jsx";
import {
  hgTemplateErrorMessage,
  hgTemplateLines,
} from "./hg_commerce_template_form.js";
import {
  hgConvertTemplate,
  hgTemplateAttributeLimit,
  hgTemplateCanUseSKU,
  hgTemplateCompareKey,
  hgTemplateDirty,
  hgTemplateDraft,
  hgTemplateEditorReducer,
  hgTemplateOrderDraft,
  hgTemplateRoles,
  hgTemplateRows,
  hgTemplateSection,
  hgTemplateSections,
  hgTemplateSKUScale,
  hgTemplateWriteBody,
} from "./hg_commerce_template_model.js";
import HGCommerceTemplatePicker from "./hg_commerce_template_picker.jsx";
import HGCommerceTemplatePreview from "./hg_commerce_template_preview.jsx";
import {
  HGCommerceTemplateDiff,
  HGCommerceTemplateVersions,
} from "./hg_commerce_template_versions.jsx";

const hgCategoryListURL = hgBuildSubMenuUrl(
  ROUTE_PATH.OPERATION_MANAGEMENT,
  "mall_commerce_categories"
);
const hgRoleLabels = new Map(hgTemplateRoles); // 属性角色的显示名称。
const hgAutosaveDelay = 1500; // 毫秒：最后一次编辑后的防抖时间。
const hgAutosaveMaxWait = 15000; // 毫秒：持续编辑最长等待时间。
const hgLeaveMessage = "当前模板有未保存的修改。确认离开？";
const hgStepBackMessage = "返回前面的步骤会撤回之后步骤在本次编辑中的输入。";

/** 类目模板工作台；页面持有唯一草稿，商家试填和历史浏览独立于写入状态。 */
export default class HGCommerceCategoryTemplatePage extends React.Component {
  static contextType = HGIAMContext;

  state = {
    hgType: "PHYSICAL", // 当前类目允许配置的商品类型。
    hgPath: [], // 从根类目到本层，空表示尚未定位。
    hgPublished: null, // 商家使用的有效线上模型；未发布会员模板为空。
    hgInherited: [], // 上级冻结规则，尚未应用当前层排除或覆盖。
    hgEditor: null, // Reducer 持有的规则、服务端锁及本地修改序号。
    hgSection: "base", // 当前步骤；导航只填充截至此处的步骤。
    hgStepDrafts: [], // 按步骤下标记录进入时的草稿快照；回退清除之后的会话输入。
    hgSelected: "", // 当前稳定属性 ID；空时右侧显示选择指引。
    hgPickerRole: "", // 字典选择器打开时指定批量添加的角色。
    hgConfigOpen: false, // 小屏配置抽屉状态。
    hgLoading: false, // 当前类目和商品类型读取状态。
    hgSaving: false, // 后台草稿请求在途，仍允许编辑。
    hgValidating: false, // 只读编译在途。
    hgCommand: "", // 发布准备、确认或提交时冻结写入。
    hgConflict: false, // 收到版本冲突后停止自动保存。
    hgError: "", // 读取、写入及权限反馈。
    hgStatus: "", // 自动保存的结果或退避提示。
    hgIssue: null, // 可定位到属性和控件的校验错误。
    hgPreview: null, // 仅服务端编译后的商家表单快照。
    hgPreviewEdit: -1, // 校验或保存回执覆盖的本地编辑序号。
    hgConfirmation: null, // 已预检且等待确认的发布修订及线上基线。
  };
  hgSession = null; // 类目或类型切换时取消旧会话所有读写。
  hgValidation = null; // 同一会话内新一轮编译取消上次编译。
  hgSaveFlight = null; // 单一工作稿一次只允许一个保存请求。
  hgTimer = null;
  hgDirtySince = 0; // 第一次未确认修改发生的时间。
  hgRetries = 0;
  hgCommandActive = false; // React 提交禁用状态前也拒绝重复启动发布。
  hgMayEdit = false; // 跟踪实时授权变化，失权停止自动保存。
  hgActor = ""; // 只在同一 IAM 账号保留未保存输入。
  hgReadAccessRefreshActor = ""; // 每次进入工作台同账号只自动复核一次缺失的模板读权限。
  hgPauseRebasedDraft = false; // 冲突后保留本页内容，必须显式保存才能覆盖服务器草稿。
  hgStage = React.createRef();
  hgAside = React.createRef();
  hgConfigDialog = React.createRef();
  hgPublishDialog = React.createRef();
  hgActionTrigger = null; // 抽屉/对话框关闭时把焦点还给触发按钮。

  componentDidMount() {
    window.addEventListener("beforeunload", this.hgBeforeLeave);
    this.hgActor = this.context?.snapshot?.user_id || "";
    this.hgMayEdit = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE);
    if (this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_READ))
      void this.hgLoad(this.state.hgType);
    else this.hgRefreshMissingReadAccess();
  }

  componentDidUpdate(hgPrevious) {
    const hgCanRead = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_READ);
    const hgCanEdit = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE);
    const hgGainedEdit = hgCanEdit && !this.hgMayEdit;
    this.hgMayEdit = hgCanEdit;
    const hgActor = this.context?.snapshot?.user_id;
    if (!hgCanRead || !hgCanEdit) this.hgClearTimer();
    if (!hgCanRead) this.hgRefreshMissingReadAccess();
    if (hgActor && hgActor !== this.hgActor) {
      this.hgActor = hgActor;
      if (hgCanRead) void this.hgLoad(this.state.hgType);
      else {
        this.hgSession?.abort();
        this.hgValidation?.abort();
        this.hgSaveFlight = null;
        this.hgSession = null;
        this.setState({
          hgEditor: null,
          hgPath: [],
          hgInherited: [],
          hgPublished: null,
          hgPreview: null,
          hgConfirmation: null,
          hgCommand: "",
          hgSaving: false,
        });
      }
      return;
    }
    if (
      hgPrevious.params?.categoryId !== this.props.params?.categoryId ||
      (!this.hgSession && hgCanRead)
    ) {
      if (hgCanRead) void this.hgLoad(this.state.hgType);
      return;
    }
    if (hgGainedEdit && hgCanRead && this.hgDirty()) this.hgQueue();
  }

  componentWillUnmount() {
    this.hgClearTimer();
    this.hgSession?.abort();
    this.hgValidation?.abort();
    window.removeEventListener("beforeunload", this.hgBeforeLeave);
  }

  hgCan = (hgPermission) =>
    hgEvaluateAccess(this.context?.snapshot, { permission: hgPermission })
      .allowed;

  /** 本地快照可能早于权限迁移或角色调整；通过现有 IAM 接口重新读取一次。 */
  hgRefreshMissingReadAccess = () => {
    const { status, snapshot, refresh } = this.context || {};
    const hgActor = snapshot?.user_id;
    if (
      status !== "ready" ||
      !hgActor ||
      hgActor === this.hgReadAccessRefreshActor ||
      !refresh
    )
      return;
    this.hgReadAccessRefreshActor = hgActor;
    void refresh({ sync: false });
  };

  hgDirty = () => hgTemplateDirty(this.state.hgEditor);
  hgHasUnsaved = () =>
    this.hgDirty() || !!this.hgSaveFlight || this.state.hgCommand === "publish";
  hgBeforeLeave = (hgEvent) => {
    if (this.hgHasUnsaved()) {
      hgEvent.preventDefault();
      hgEvent.returnValue = "";
    }
  };
  hgClearTimer = () => {
    clearTimeout(this.hgTimer);
    this.hgTimer = null;
  };

  /** 保留本页输入的冲突处理只更新服务端锁；切换上下文后旧请求不能回填。 */
  hgLoad = async (hgType, hgKeepDraft = false) => {
    this.hgClearTimer();
    this.hgValidation?.abort();
    this.hgSession?.abort();
    const hgRequest = new AbortController();
    this.hgSession = hgRequest;
    this.hgSaveFlight = null;
    this.hgRetries = 0;
    this.hgDirtySince = 0;
    this.hgPauseRebasedDraft = hgKeepDraft;
    this.hgCommandActive = false;
    const hgCategoryID = this.props.params?.categoryId;
    this.setState({
      hgType,
      hgLoading: true,
      hgSaving: false,
      hgValidating: false,
      hgError: "",
      hgStatus: "",
      hgIssue: null,
      hgConfirmation: null,
      hgCommand: "",
      hgPickerRole: "",
      hgConfigOpen: false,
      hgPreview: null,
      hgPreviewEdit: -1,
      ...(!hgKeepDraft && {
        hgEditor: null,
        hgPath: [],
        hgInherited: [],
        hgPublished: null,
        hgConflict: false,
      }),
    });
    try {
      if (!hgCategoryID || !/^[0-9A-Za-z_-]{1,64}$/.test(hgCategoryID))
        throw new Error("缺少有效类目 ID，请从商品类目列表进入。");
      const { path, latest, inherited, published } =
        await HGCommerceCategoryTemplateVM.hgLoad(
          hgCategoryID,
          hgType,
          hgRequest.signal
        );
      if (hgRequest.signal.aborted) return;
      this.setState(({ hgEditor }) => ({
        hgPath: path,
        hgInherited: inherited,
        hgPublished: published,
        hgConflict: false,
        hgEditor: hgTemplateEditorReducer(hgEditor, {
          type: hgKeepDraft ? "rebase" : "load",
          latest,
        }),
        ...(hgKeepDraft
          ? { hgStatus: "已读取最新修订；本页输入保留，核对后请手动保存。" }
           : { hgSelected: "", hgSection: "base", hgStepDrafts: [] }),
      }));
    } catch (hgError) {
      if (!hgRequest.signal.aborted)
        this.setState({
          hgError: hgTemplateErrorMessage(hgError, "类目模板加载失败。"),
        });
    } finally {
      if (!hgRequest.signal.aborted) this.setState({ hgLoading: false });
    }
  };

  hgSwitch = (hgType) => {
    if (this.hgCommandActive || this.hgSaveFlight) return;
    if (!this.hgDirty() || window.confirm(hgLeaveMessage))
      void this.hgLoad(hgType);
  };

  hgChange = (hgDraft, hgRestoreVersion = 0, hgPatch = {}) => {
    if (
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE) ||
      this.hgCommandActive ||
      this.state.hgConfirmation
    )
      return;
    this.hgRetries = 0;
    this.setState(
      ({ hgEditor }) => ({
        hgEditor: hgTemplateEditorReducer(hgEditor, {
          type: "change",
          draft: hgDraft,
          restoreVersion: hgRestoreVersion,
        }),
        hgError: "",
        hgStatus: "",
        hgIssue: null,
        ...hgPatch,
      }),
      () => this.hgQueue()
    );
  };

  hgQueue = (hgBackoff) => {
    this.hgClearTimer();
    if (
      !this.hgDirty() ||
      this.state.hgLoading ||
      this.state.hgConflict ||
      this.hgCommandActive ||
      this.state.hgConfirmation ||
      this.hgPauseRebasedDraft ||
      this.state.hgValidating ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_READ) ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE) ||
      (this.state.hgEditor.restoreVersion &&
        !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_RESTORE))
    )
      return;
    if (!this.hgDirtySince) this.hgDirtySince = Date.now();
    if (this.hgSaveFlight) return; // 当前请求结束后根据 edit/saved 差异安排下一次。
    const hgDelay =
      hgBackoff ??
      Math.min(
        hgAutosaveDelay,
        Math.max(0, this.hgDirtySince + hgAutosaveMaxWait - Date.now())
      );
    this.hgTimer = setTimeout(() => {
      this.hgTimer = null;
      void this.hgSave().catch(() => {
        /* 保存方法已记录错误并保留草稿。 */
      });
    }, hgDelay);
  };

  /** 保存请求只传点击或调度时的快照和并发锁，同一版本的迟到回执不会替换后续改动。 */
  hgSave = (hgForce = false) => {
    if (this.hgSaveFlight) return this.hgSaveFlight;
    const { hgEditor, hgConflict } = this.state;
    if (
      !hgEditor ||
      hgConflict ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_READ) ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE) ||
      (hgEditor.restoreVersion &&
        !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_RESTORE))
    )
      return Promise.reject(new Error("未获授权或草稿有冲突。"));
    if (!hgForce && !this.hgDirty()) return Promise.resolve(hgEditor.latest);
    this.hgPauseRebasedDraft = false;
    this.hgClearTimer();
    const hgRequest = this.hgSession;
    this.setState({ hgSaving: true, hgError: "", hgIssue: null });
    const hgFlight = this.hgSaveSnapshot(hgEditor, hgRequest);
    this.hgSaveFlight = hgFlight;
    return hgFlight;
  };

  hgSaveSnapshot = async (hgSnapshot, hgRequest) => {
    let hgSchedule = false;
    let hgDelay;
    try {
      // 先让保存门闩就位，序列化出错也会走相同的清理路径。
      await Promise.resolve();
      const hgBody = hgTemplateWriteBody(
        hgSnapshot.latest,
        hgSnapshot.draft,
        hgSnapshot.restoreVersion
      );
      const hgLatest = await HGCommerceCategoryTemplateVM.hgSave(
        hgBody,
        hgRequest.signal
      );
      if (hgRequest.signal.aborted) return null;
      if (
        !HGCommerceCategoryTemplateVM.hgMatches(
          hgLatest,
          hgBody.categoryId,
          hgBody.productType
        ) ||
        hgLatest.published ||
        !hgLatest.draftRevision
      ) {
        throw new Error("保存回执缺少有效的草稿修订，请重新读取确认。");
      }
      this.hgRetries = 0;
      hgSchedule = true;
      if (this.state.hgEditor.edit === hgSnapshot.edit) this.hgDirtySince = 0;
      await new Promise((hgResolve) =>
        this.setState(
          ({ hgEditor, hgPreview, hgSection }) => ({
            hgEditor: hgTemplateEditorReducer(hgEditor, {
              type: "saved",
              latest: hgLatest,
              edit: hgSnapshot.edit,
            }),
            ...(hgEditor.edit === hgSnapshot.edit &&
              (hgPreview || hgSection === "preview") && {
                hgPreview: hgLatest,
                hgPreviewEdit: hgSnapshot.edit,
              }),
            hgStatus: `草稿 V${hgLatest.templateVersion} · 修订 ${hgLatest.draftRevision} 已保存`,
          }),
          hgResolve
        )
      );
      return hgLatest;
    } catch (hgError) {
      if (hgRequest.signal.aborted) return null;
      if (
        this.state.hgEditor.edit !== hgSnapshot.edit &&
        (hgError.hgIssue || [400, 422].includes(hgError.status))
      ) {
        hgSchedule = true; // 规则错误属于已被修改的旧输入；下一轮校验新输入，版本及授权冲突仍须处理。
        return null;
      }
      this.hgHandleError(hgError, "模板草稿保存失败。");
      if (
        hgError.code === 1401005 &&
        this.state.hgEditor.edit === hgSnapshot.edit &&
        this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE)
      ) {
        try {
          await this.hgCompile(hgSnapshot);
        } catch (hgCheckError) {
          if (!hgRequest.signal.aborted)
            this.hgHandleError(hgCheckError, "模板规则未通过校验。");
        }
      }
      if (
        !hgError.hgIssue &&
        (!hgError.status || hgError.status === 429 || hgError.status >= 500) &&
        this.hgRetries < 3
      ) {
        this.hgRetries += 1;
        hgSchedule = true;
        hgDelay = hgAutosaveDelay * 2 ** this.hgRetries;
        this.setState({
          hgStatus: `暂未保存，稍后重试（${this.hgRetries}/3）。`,
        });
      }
      throw hgError;
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgSaveFlight = null;
        this.setState({ hgSaving: false }, () => {
          if (hgSchedule) this.hgQueue(hgDelay);
        });
      }
    }
  };

  hgHandleError = (hgError, hgFallback) => {
    if (hgError.status === 403) void this.context?.refresh?.();
    this.setState({
      hgError: hgTemplateErrorMessage(hgError, hgFallback),
      ...(hgError.hgIssue ? { hgIssue: hgError.hgIssue } : {}),
      ...(hgError.status === 409
        ? { hgConflict: true, hgStatus: "版本或修订已变化，已暂停自动保存。" }
        : {}),
    });
  };

  hgCompile = async (hgSnapshot, hgResumeAutosave = false) => {
    const hgBody = hgTemplateWriteBody(
      hgSnapshot.latest,
      hgSnapshot.draft,
      hgSnapshot.restoreVersion
    );
    this.hgValidation?.abort();
    const hgRequest = new AbortController();
    this.hgValidation = hgRequest;
    this.setState({ hgValidating: true, hgIssue: null });
    try {
      const hgResult = await HGCommerceCategoryTemplateVM.hgValidate(
        hgBody,
        hgRequest.signal
      );
      if (
        hgRequest.signal.aborted ||
        this.state.hgEditor?.edit !== hgSnapshot.edit
      )
        return null;
      if (hgResult.issue) {
        this.setState({
          hgIssue: hgResult.issue,
          hgError: "",
          hgStatus: "模板还有配置问题。",
        });
        return null;
      }
      if (
        !HGCommerceCategoryTemplateVM.hgMatches(
          hgResult,
          hgBody.categoryId,
          hgBody.productType
        )
      )
        throw new Error("服务端未返回可用的编译结果。");
      this.setState({
        hgPreview: hgResult,
        hgPreviewEdit: hgSnapshot.edit,
        hgStatus: "服务端模板校验通过。",
        hgError: "",
      });
      return hgResult;
    } finally {
      if (!hgRequest.signal.aborted)
        this.setState(
          { hgValidating: false },
          hgResumeAutosave ? this.hgQueue : undefined
        );
    }
  };

  hgCheck = async () => {
    const hgRequest = this.hgSession;
    if (
      !hgRequest ||
      this.hgCommandActive ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE) ||
      this.state.hgConflict
    )
      return;
    this.hgClearTimer();
    try {
      if (this.hgSaveFlight) await this.hgSaveFlight;
      if (
        !hgRequest.signal.aborted &&
        this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE) &&
        !this.state.hgConflict
      )
        await this.hgCompile(this.state.hgEditor, true);
    } catch (hgError) {
      if (!hgRequest.signal.aborted)
        this.hgHandleError(hgError, "模板校验失败。");
    }
  };

  hgPreparePublish = async (hgEvent) => {
    if (
      this.hgCommandActive ||
      this.state.hgConflict ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_PUBLISH) ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE)
    )
      return;
    this.hgCommandActive = true;
    this.hgActionTrigger = hgEvent.currentTarget;
    this.hgClearTimer();
    this.setState({ hgCommand: "prepare", hgError: "" });
    const hgRequest = this.hgSession;
    try {
      if (this.hgSaveFlight) await this.hgSaveFlight;
      if (hgRequest.signal.aborted) return;
      if (this.hgDirty()) await this.hgSave();
      if (
        hgRequest.signal.aborted ||
        !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_PUBLISH) ||
        !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE)
      )
        return;
      const hgSnapshot = this.state.hgEditor;
      if (hgSnapshot.latest.published || this.hgDirty()) return;
      const hgCompiled = await this.hgCompile(hgSnapshot);
      if (!hgCompiled || hgRequest.signal.aborted) return;
      if (
        hgTemplateCompareKey(hgCompiled.attributes) !==
        hgTemplateCompareKey(hgSnapshot.latest.attributes)
      ) {
        this.setState({
          hgError: "属性库或上级规则已更新。请重新保存草稿，再核对最新差异。",
        });
        return;
      }
      const { categoryId, productType, templateVersion, draftRevision } =
        hgSnapshot.latest;
      const hgFresh = await HGCommerceCategoryTemplateVM.hgLoad(
        categoryId,
        productType,
        hgRequest.signal
      );
      if (hgRequest.signal.aborted) return;
      if (
        hgFresh.latest.published ||
        hgFresh.latest.templateVersion !== templateVersion ||
        hgFresh.latest.draftRevision !== draftRevision
      ) {
        this.hgHandleError({ status: 409 }, "草稿修订已经变化。");
        return;
      }
      this.setState(
        {
          hgConfirmation: {
            hgLatest: hgSnapshot.latest,
            hgBefore: hgFresh.published,
            hgAfter: hgCompiled,
            hgFingerprint: hgFresh.publishedFingerprint,
          },
        },
        () => this.hgPublishDialog.current?.showModal()
      );
    } catch (hgError) {
      if (!hgRequest.signal.aborted)
        this.hgHandleError(hgError, "发布预检失败。");
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgCommandActive = false;
        this.setState({ hgCommand: "" }, () => this.hgQueue());
      }
    }
  };

  hgPublish = async () => {
    if (
      this.hgCommandActive ||
      !this.state.hgConfirmation ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_PUBLISH)
    )
      return;
    this.hgCommandActive = true;
    const hgRequest = this.hgSession;
    const { hgLatest, hgFingerprint } = this.state.hgConfirmation;
    this.setState({ hgCommand: "publish", hgError: "" });
    try {
      await HGCommerceCategoryTemplateVM.hgPublish(
        hgLatest,
        hgFingerprint,
        hgRequest.signal
      );
      if (hgRequest.signal.aborted) return;
      this.hgPublishDialog.current?.close();
      const hgReload = this.hgLoad(hgLatest.productType);
      const hgReloadSession = this.hgSession;
      await hgReload;
      if (!hgReloadSession.signal.aborted)
        this.setState(({ hgPublished }) =>
          hgPublished?.templateVersion === hgLatest.templateVersion
            ? { hgStatus: "模板已发布，新商品可按当前规则配置。" }
            : null
        );
    } catch (hgError) {
      if (!hgRequest.signal.aborted) {
        this.hgPublishDialog.current?.close();
        this.hgHandleError(hgError, "发布未确认，请重新核对最新版本。");
      }
    } finally {
      if (!hgRequest.signal.aborted) {
        this.hgCommandActive = false;
        this.setState({ hgCommand: "" });
      }
    }
  };

  hgDraft = () => this.state.hgEditor.draft;
  hgRows = () =>
    hgTemplateRows(
      this.hgDraft(),
      this.state.hgInherited,
      this.state.hgEditor.latest.attributes
    );
  hgPatchRow = (hgID, hgPatch) => {
    const hgDraft = this.hgDraft();
    // 角色跨区时从当前列表移走该属性；仍停留在当前步骤，避免改角色时误触回退。
    const hgMoved = hgPatch.kind && this.state.hgSection !== "filter" &&
      hgTemplateSection(hgPatch.kind) !== this.state.hgSection;
    if (hgMoved) this.hgConfigDialog.current?.close();
    this.hgChange(
      {
        ...hgDraft,
        hgBindings: hgDraft.hgBindings.map((hgRow) =>
          hgRow.attributeId === hgID ? { ...hgRow, ...hgPatch } : hgRow
        ),
      },
      0,
      hgMoved ? { hgSelected: "", hgConfigOpen: false } : {}
    );
  };

  hgSelectRow = (hgRow, hgField, hgTrigger) => {
    if (hgTrigger) this.hgActionTrigger = hgTrigger;
    const hgConfigOpen =
      this.hgAside.current &&
      getComputedStyle(this.hgAside.current).display === "none";
    this.setState(
      { hgSelected: hgRow.attributeId, hgConfigOpen: Boolean(hgConfigOpen) },
      () => {
        if (hgConfigOpen && !this.hgConfigDialog.current?.open)
          this.hgConfigDialog.current?.showModal();
        if (hgField)
          this.hgFocusField(
            hgConfigOpen ? this.hgConfigDialog.current : this.hgAside.current,
            hgField
          );
      }
    );
  };

  hgFocusField = (hgRegion, hgField) => {
    const hgControl = [
      ...(hgRegion?.querySelectorAll("[data-hg-template-field]") || []),
    ].find((hgItem) => hgItem.dataset.hgTemplateField === hgField);
    (hgControl || this.hgStage.current)?.focus();
  };

  hgOpenIssue = () => {
    const { attributeId, field } = this.state.hgIssue;
    const hgRow =
      attributeId &&
      this.hgRows().find((hgItem) => hgItem.attributeId === attributeId);
    const hgPolicy =
      field === "excludeIds" ||
      field === "skuPolicy" ||
      field.startsWith("hgMax") ||
      field === "hgMinSaleDimensions";
    const hgSearchFlag = field === "filterable" || field === "searchable";
    const hgTab = hgPolicy
      ? "policy"
      : hgSearchFlag
      ? "filter"
      : hgRow
      ? hgTemplateSection(hgRow.kind)
      : this.state.hgSection;
    this.hgOpenSection(hgTab, () => {
      const hgCurrentRow = hgRow && this.hgRows().find(
        (hgItem) => hgItem.attributeId === attributeId
      ); // 回退后用当下的草稿，不重新打开已撤销的属性。
      if (hgCurrentRow && hgTab === "filter") {
        const hgControl = [
          ...(this.hgStage.current?.parentElement.querySelectorAll("[data-hg-template-attribute]") || []),
        ].find((hgItem) => hgItem.dataset.hgTemplateAttribute === attributeId &&
          hgItem.dataset.hgTemplateField === field);
        (hgControl || this.hgStage.current)?.focus();
      } else if (hgCurrentRow && !hgPolicy &&
        hgTemplateSection(hgCurrentRow.kind) === hgTab) {
        this.hgSelectRow(
          hgCurrentRow,
          this.hgDraft().hgInline && field === "hgOptionsText"
            ? "hgInlineOptionsText"
            : field
        );
      } else this.hgFocusField(this.hgStage.current?.parentElement, field);
    });
  };

  hgAdd = (hgItems) => {
    const hgDraft = this.hgDraft();
    const hgRole = this.state.hgPickerRole;
    const hgRows = this.hgRows();
    const hgSKUCount = hgRows.filter(({ kind }) => kind === "sale").length;
    const hgCapacity = (Number(hgDraft.hgMaxSaleDimensions) || 5) - hgSKUCount;
    const hgLocalIDs = new Set(
      hgDraft.hgBindings.map(({ attributeId }) => attributeId)
    );
    const hgEligible = hgItems.filter(
      (hgItem) =>
        !hgLocalIDs.has(hgItem.attributeId) &&
        (hgRole !== "sale" || hgTemplateCanUseSKU(hgItem))
    );
    if (
      !hgEligible.length ||
      (hgRole === "sale" &&
        (hgDraft.hgDisableSaleDimensions || hgEligible.length > hgCapacity))
    ) {
      this.setState({
        hgPickerRole: "",
        hgError: "添加后将超过销售维度规则，请缩减选择或调整 SKU 规则。",
      });
      return;
    }
    const hgAdded = hgEligible
      .slice(0, hgTemplateAttributeLimit - hgDraft.hgBindings.length)
      .map((hgItem) => ({
        attributeId: hgItem.attributeId,
        hgLibraryName: hgItem.name,
        hgDataType: hgItem.dataType,
        hgOptionCount: hgItem.optionCount,
        kind: hgRole,
        inputType: "",
        required: hgRole === "sale",
        optionPolicy: "all",
        hgOptionsText: "",
        hgDefaultsText: "",
        hgConditionsText: "",
        ...(hgRole === "sale" ? { maxValues: 10 } : {}),
      }));
    const hgAddedIDs = new Set(hgAdded.map(({ attributeId }) => attributeId));
    this.hgChange(
      {
        ...hgDraft,
        hgBindings: [...hgDraft.hgBindings, ...hgAdded],
        hgExcludeText: hgTemplateLines(hgDraft.hgExcludeText)
          .filter((id) => !hgAddedIDs.has(id))
          .join("\n"),
      },
      0,
      { hgPickerRole: "", hgSelected: hgAdded[0]?.attributeId }
    );
    if (hgAdded[0]) this.hgSelectRow(hgAdded[0]);
  };

  hgRemove = (hgRow) => {
    if (
      !window.confirm(
        `${hgRow.hgInherited ? "排除继承属性" : "移除本层绑定"}「${
          hgRow.hgLabel
        }」？历史商品仍使用原模板。`
      )
    )
      return;
    const hgDraft = this.hgDraft();
    this.hgConfigDialog.current?.close();
    this.hgChange(
      {
        ...hgDraft,
        hgBindings: hgDraft.hgBindings.filter(
          ({ attributeId }) => attributeId !== hgRow.attributeId
        ),
        hgExcludeText: hgRow.hgInherited
          ? [...hgTemplateLines(hgDraft.hgExcludeText), hgRow.attributeId].join(
              "\n"
            )
          : hgDraft.hgExcludeText,
      },
      0,
      { hgSelected: "", hgConfigOpen: false }
    );
  };

  /** 拖动与位置选择共用插入排序；从小屏抽屉改位置成功后关闭抽屉以显示移动过程。 */
  hgMove = (hgRows, hgFrom, hgTo, hgRevealTable = false) => {
    const hgDraft = this.hgDraft();
    const hgNext = hgTemplateOrderDraft(hgDraft, hgRows, hgFrom, hgTo);
    if (!hgNext) {
      this.setState({ hgError: "该位置受继承属性的优先级限制，请选择其它位置。" });
    } else if (hgNext !== hgDraft) {
      this.hgChange(hgNext);
      if (hgRevealTable && this.state.hgConfigOpen) this.hgConfigDialog.current?.close();
    }
  };

  hgRestore = (hgVersion) => {
    if (
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_RESTORE) ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE) ||
      this.hgSaveFlight
    )
      return;
    const hgDraft = hgTemplateDraft(hgVersion);
    if (
      !window.confirm(
        `用 V${hgVersion.templateVersion} 的配置创建新草稿？当前未保存修改将被替换。`
      )
    )
      return;
    try {
      this.hgChange(
        (this.state.hgEditor.latest.rules || this.state.hgInherited.length) &&
          hgDraft.hgInline
          ? hgConvertTemplate(hgDraft)
          : hgDraft,
        hgVersion.templateVersion,
        { hgSection: "base", hgStepDrafts: [], hgSelected: "", hgPreview: null }
      );
    } catch (hgError) {
      this.hgHandleError(hgError, "历史规则不能复制。");
    }
  };

  /** 前进保留草稿，回退恢复离开目标步骤时的快照；保留服务端修订锁和已加载模板。 */
  hgOpenSection = (hgSection, hgAfterFocus) => {
    if (this.hgCommandActive || this.state.hgConfirmation) return;
    const { hgSection: hgCurrent, hgStepDrafts, hgEditor } = this.state;
    const hgFrom = hgTemplateSections.findIndex(([hgID]) => hgID === hgCurrent);
    const hgTo = hgTemplateSections.findIndex(([hgID]) => hgID === hgSection);
    const hgDraft = hgEditor.draft; // 不可变编辑状态，快照可安全和当前草稿共享引用。
    const hgRollback = hgTo < hgFrom ? hgStepDrafts[hgTo + 1] : null;
    const hgReset = hgRollback && hgRollback !== hgDraft; // 只在撤回了草稿变化时请求新修订。
    if (hgReset && !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE)) return;
    // 校验定位是快捷入口；若也会撤销输入，先让操作者确认。
    if (hgReset && hgAfterFocus && !window.confirm(hgStepBackMessage)) return;
    const hgSteps = hgStepDrafts.slice(0, hgTo + 1);
    for (let hgIndex = hgFrom + 1; hgIndex <= hgTo; hgIndex++) {
      hgSteps[hgIndex] = hgDraft; // 直接跳过的步骤也记录同一份值，允许之后回到任意一步。
    }
    const hgRow = this.hgRows().find(
      ({ attributeId }) => attributeId === this.state.hgSelected
    );
    const hgSelected =
      !hgReset && hgRow &&
      (hgSection === "filter" || hgTemplateSection(hgRow.kind) === hgSection)
        ? hgRow.attributeId
        : "";
    if (hgTo < hgFrom) this.hgConfigDialog.current?.close();
    if (hgReset) {
      this.hgValidation?.abort();
      this.hgRetries = 0;
    }
    this.setState(
      ({ hgEditor: hgLatestEditor }) => ({
        hgSection,
        hgSelected,
        hgStepDrafts: hgSteps,
        hgPickerRole: "",
        ...(hgReset && {
          hgEditor: hgTemplateEditorReducer(hgLatestEditor, { type: "change", draft: hgRollback }),
          hgPreview: null,
          hgPreviewEdit: -1,
          hgValidating: false,
          hgIssue: null,
          hgStatus: "已撤回后续步骤在本次编辑中的输入。",
          ...(!this.state.hgConflict && { hgError: "" }),
        }),
      }),
      () => {
        this.hgStage.current?.focus();
        hgAfterFocus?.();
        if (hgReset) this.hgQueue();
        if (hgSection === "preview" && hgFrom !== hgTo) void this.hgCheck();
      }
    );
  };

  renderHeader() {
    const {
      hgPath,
      hgType,
      hgEditor,
      hgPublished,
      hgLoading,
      hgSaving,
      hgCommand,
    } = this.state;
    const hgCategory = hgPath.at(-1);
    return (
      <header className={editor.header}>
        <div className={styles.stack}>
          <p className={styles.muted}>
            运营管理 / 商城管理 / 商品类目
            {hgCategory
              ? ` / ${hgPath.map(({ name }) => name).join(" / ")}`
              : ""}
          </p>
          <h1>
            {hgCategory ? `${hgCategory.name} · 属性模板` : "类目属性模板"}
          </h1>
          {hgCategory && (
            <p>
              <code>{hgCategory.categoryId}</code> ·{" "}
              {hgPublished
                ? `线上 V${hgPublished.templateVersion}`
                : "当前类型未发布"}
              {hgEditor?.latest &&
                !hgEditor.latest.published &&
                hgEditor.latest.templateVersion > 0 &&
                ` · 草稿 V${hgEditor.latest.templateVersion} / 修订 ${
                  hgEditor.latest.draftRevision || 0
                }`}
            </p>
          )}
        </div>
        <div className={styles.row}>
          {hgCategory && (
            <label className={styles.field}>
              商品类型
              <select
                value={hgType}
                disabled={hgLoading || hgSaving || !!hgCommand}
                onChange={(e) => this.hgSwitch(e.target.value)}
              >
                <option value="PHYSICAL">实物商品</option>
                <option value="MEMBERSHIP_CARD">会员卡</option>
              </select>
            </label>
          )}
          {this.renderBackLink()}
        </div>
      </header>
    );
  }

  /** 读权限尚未取得时，也能返回来时的商品类目列表。 */
  renderBackLink() {
    return (
      <Link
        className={styles.secondary}
        to={hgCategoryListURL}
        onClick={(hgEvent) =>
          this.props.pageNavigator?.backFromLink(hgEvent, hgCategoryListURL)
        }
      >
        返回商品类目
      </Link>
    );
  }

  renderReadAccess() {
    const { status, refresh } = this.context || {};
    return (
      <>
        <header className={editor.header}>
          <h1>类目属性模板</h1>
          {this.renderBackLink()}
        </header>
        <p role="status">
          {status === "loading"
            ? "正在读取运营权限…"
            : status === "error"
            ? "运营权限读取失败，请重试。"
            : "读取模板需要 mall:template:read 权限。"}
        </p>
        {refresh && status !== "loading" && (
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void refresh({ sync: false })}
            >
              重新检查权限
            </button>
          </div>
        )}
      </>
    );
  }

  /** 属性分区展示可拖动顺序；筛选分区复用列并保留筛选、搜索开关。 */
  renderTable(hgAll, hgDisabled) {
    const { hgSection, hgSelected } = this.state;
    const hgFilter = hgSection === "filter";
    const hgRows = hgFilter
      ? hgAll
      : hgAll.filter(({ kind }) => hgTemplateSection(kind) === hgSection);
    const hgLocal = hgRows.filter(({ hgInherited }) => !hgInherited);
    const hgCanPick = this.hgCan(HG_PERMISSIONS.MALL_ATTRIBUTE_READ);
    const hgDraft = this.hgDraft();
    // 列和拖动回调共享这一次渲染的行顺序，索引始终对应同一份数据。
    const hgColumns = this.hgTableColumns(hgFilter, hgDisabled, hgSelected);
    const hgReorder = !hgFilter && !hgDisabled && hgRows.length > 1 && hgLocal.length
      ? {
          onMove: (hgFrom, hgTo) => this.hgMove(hgRows, hgFrom, hgTo),
          canMove: (hgRow) => !hgRow.hgInherited,
          canDrop: () => true, // 继承属性可以作为落点；保存时不会改写它。
        }
      : undefined;
    return (
      <>
        {hgFilter ? (
          <p className={styles.muted}>
            已公开的枚举和标准引用可用于目录筛选。搜索标记可保存，当前目录不提供数值区间或独立搜索索引。
          </p>
        ) : (
          <div className={`${styles.row} ${styles.split}`}>
            <span>
              {hgRows.length} 项 · {hgLocal.length} 项本层配置
            </span>
            {hgDraft.hgInline ? (
              <button
                type="button"
                className={styles.secondary}
                disabled={hgDisabled}
                onClick={() => {
                  if (
                    !window.confirm(
                      "转换后使用公共字典的类型和选项，可能需要调整旧值或单位。确认在草稿中转换？"
                    )
                  )
                    return;
                  try {
                    this.hgChange(hgConvertTemplate(hgDraft));
                  } catch (hgError) {
                    this.hgHandleError(hgError, "无法转换旧模板。");
                  }
                }}
              >
                改用公共属性库
              </button>
            ) : (
              <button
                type="button"
                className={styles.primary}
                disabled={
                  hgDisabled ||
                  !hgCanPick ||
                  hgDraft.hgBindings.length >= hgTemplateAttributeLimit
                }
                title={hgCanPick ? undefined : "需要 mall:attribute:read"}
                onClick={(e) => {
                  this.hgActionTrigger = e.currentTarget;
                  this.setState({
                    hgPickerRole: {
                      base: "basic",
                      detail: "detail",
                      sale: "sale",
                    }[hgSection],
                  });
                }}
              >
                添加属性
              </button>
            )}
          </div>
        )}
        {hgReorder && (
          <small className={styles.muted}>
            拖动末列把手，或打开「配置」选择显示位置。优先级就是当前列表的名次，数字越小越靠前。
          </small>
        )}
        {hgRows.length ? (
          <HGTablePage
            key={hgSection}
            className={editor.attributeTable}
            columns={hgColumns}
            dataSource={hgRows}
            rowKey="attributeId"
            align="left"
            fillHeight={false}
            animateRowReorder
            reorder={hgReorder}
          />
        ) : (
          <p className={styles.muted}>当前分区没有属性。</p>
        )}
        {hgSection === "sale" && this.renderScale()}
      </>
    );
  }

  /** 筛选与搜索都要求字段公开，筛选另外要求枚举或标准引用。 */
  hgCanSearchBy(hgRow, hgFilter) {
    const hgCanExpose = !hgRow.hiddenInDetail && hgRow.hgDataType !== "media" && hgRow.inputType !== "media";
    if (!hgCanExpose || !hgFilter) return hgCanExpose;
    const hgEnum = hgRow.hgDataType
      ? ["enum", "reference"].includes(hgRow.hgDataType)
      : ["select", "multi_select", "color_select"].includes(hgRow.inputType);
    return hgEnum;
  }

  /** 筛选行内的字段仍可被服务端校验定位，继承字段保持只读。 */
  renderSearchFlag(hgRow, hgKey, hgLabel, hgDisabled) {
    const hgEligible = this.hgCanSearchBy(hgRow, hgKey === "filterable");
    return (
      <input
        type="checkbox"
        aria-label={`${hgLabel} ${hgRow.hgLabel}`}
        data-hg-template-attribute={hgRow.attributeId}
        data-hg-template-field={hgKey}
        checked={Boolean(hgRow[hgKey])}
        disabled={hgDisabled || hgRow.hgInherited || (!hgEligible && !hgRow[hgKey])}
        onChange={(e) =>
          this.hgPatchRow(hgRow.attributeId, { [hgKey]: e.target.checked })
        }
      />
    );
  }

  /** 公共表格按业务 ID 保留行身份；排序列由 HGTablePage 的受控模式追加。 */
  hgTableColumns(hgFilter, hgDisabled, hgSelected) {
    return [
      {
        key: "attribute",
        title: "属性",
        minWidth: 145,
        render: (_, hgRow) => (
          <div className={editor.attributeCell}>
            <button
              type="button"
              className={editor.attributeLink}
              aria-pressed={hgSelected === hgRow.attributeId}
              onClick={(e) => this.hgSelectRow(hgRow, "", e.currentTarget)}
            >
              {hgRow.hgLabel}
            </button>
            <small>
              {hgRow.hgInherited ? "继承" : "本层"} · {hgRow.attributeId}
              {hgRow.displayGroup ? ` · ${hgRow.displayGroup}` : ""}
            </small>
          </div>
        ),
      },
      {
        title: "角色 / 类型",
        key: "kind",
        width: 105,
        render: (_, { kind, hgDataType }) => (
          <div>
            {hgRoleLabels.get(kind)}
            {hgDataType && <small>{hgAttributeTypeLabels[hgDataType] || hgDataType}</small>}
          </div>
        ),
      },
      {
        key: "requirement",
        title: hgFilter ? "可筛选" : "要求",
        width: hgFilter ? 140 : 72,
        render: (_, hgRow, hgIndex) => {
          if (!hgFilter) return hgRow.required ? "必填" : "选填";
          const hgColor = hgRow.skuDisplayStyle === "color_swatch" || hgRow.inputType === "color_select";
          return (
            <div>
              {this.renderSearchFlag(hgRow, "filterable", "筛选", hgDisabled)}
              <small>
                {this.hgCanSearchBy(hgRow, true)
                  ? `${hgColor ? "色块" : "标准选项"} · 优先级 ${hgIndex + 1}`
                  : "暂无目录筛选方式"}
              </small>
            </div>
          );
        },
      },
      {
        key: "priority",
        title: hgFilter ? "搜索标记" : "优先级",
        width: 92,
        render: (_, hgRow, hgIndex) => hgFilter
          ? this.renderSearchFlag(hgRow, "searchable", "搜索", hgDisabled)
          : hgIndex + 1,
      },
      {
        key: "actions",
        title: "操作",
        width: 96,
        render: (_, hgRow) => (
          <button
            type="button"
            className={styles.chip}
            aria-label={`配置 ${hgRow.hgLabel}`}
            onClick={(e) => this.hgSelectRow(hgRow, "", e.currentTarget)}
          >
            配置
          </button>
        ),
      },
    ];
  }

  renderScale() {
    const hgDraft = this.hgDraft();
    const hgLatest = this.state.hgEditor.latest;
    const hgFields = this.hgRows().map((hgRow) => {
      const hgCompiled = hgLatest.attributes.find(
        ({ attributeId }) => attributeId === hgRow.attributeId
      );
      // 只用有界的标准值计数；白名单修改立即反映到估算，最终以 Go 编译结果为准。
      const hgCount =
        hgRow.optionPolicy === "whitelist"
          ? new Set(hgTemplateLines(hgRow.hgOptionsText)).size
          : hgRow.optionPolicy === "none"
          ? 0
          : hgRow.hgOptionCount ??
            hgRow.options?.length ??
            hgCompiled?.options?.length ??
            0;
      return { ...hgRow, name: hgRow.hgLabel, optionCount: hgCount };
    });
    const { dimensions, total } = hgTemplateSKUScale(hgFields);
    const hgMaxSKU = Number(hgDraft.hgMaxSkuCount) || 500;
    return (
      <div className={`${styles.box} ${styles.stack}`}>
        <h3>标准选项的理论组合</h3>
        <p>
          {dimensions.length
            ? dimensions
                .map(
                  ({ name, count, limit }) =>
                    `${name} ${count} 种（商家最多选 ${limit}）`
                )
                .join(" × ")
            : "无销售维度，使用默认 SKU"}
        </p>
        <p>
          <strong>{total.toLocaleString("zh-CN")}</strong> 个理论组合 · 商品上限{" "}
          {hgMaxSKU}
        </p>
        {total > hgMaxSKU && (
          <p className={editor.warning}>
            候选全集超过上限。商家选择的规格满足上限后才能生成矩阵。
          </p>
        )}
        <small>按已读取的标准值估算，不包含自定义选项。</small>
      </div>
    );
  }

  renderPolicy(hgDisabled) {
    const hgDraft = this.hgDraft();
    const hgValue = (hgKey) => (e) =>
      this.hgChange({
        ...hgDraft,
        [hgKey]:
          e.target.type === "checkbox" ? e.target.checked : e.target.value,
      });
    if (hgDraft.hgInline)
      return (
        <p>
          本版本使用旧内联属性。先在属性分区转换为公共绑定，才能设置新的 SKU
          规则和继承排除。
        </p>
      );
    return (
      <>
        <fieldset
          className={`${styles.fieldset} ${styles.stack}`}
          disabled={hgDisabled}
          data-hg-template-field="skuPolicy"
          tabIndex={-1}
        >
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={!hgDraft.hgDisableSaleDimensions}
              onChange={(e) =>
                this.hgChange({
                  ...hgDraft,
                  hgDisableSaleDimensions: !e.target.checked,
                  ...(!e.target.checked
                    ? { hgAllowCustomDimension: false, hgMinSaleDimensions: "" }
                    : {}),
                })
              }
            />
            启用销售规格
          </label>
          <div className={styles.grid}>
            {[
              ["hgMinSaleDimensions", "最少销售维度", 5, "0（允许默认 SKU）"],
              ["hgMaxSaleDimensions", "最多销售维度", 5, "平台上限 5"],
              ["hgMaxSkuCount", "最多 SKU 数", 500, "平台上限 500"],
            ].map(([hgKey, hgLabel, hgMax, hgPlaceholder]) => (
              <label className={styles.field} key={hgKey}>
                {hgLabel}
                <input
                  data-hg-template-field={hgKey}
                  type="number"
                  min="1"
                  max={hgMax}
                  placeholder={hgPlaceholder}
                  disabled={hgDraft.hgDisableSaleDimensions}
                  value={hgDraft[hgKey]}
                  onChange={hgValue(hgKey)}
                />
              </label>
            ))}
          </div>
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              checked={!hgDraft.hgRequireCompleteMatrix}
              disabled={hgDraft.hgDisableSaleDimensions}
              onChange={(e) =>
                this.hgChange({
                  ...hgDraft,
                  hgRequireCompleteMatrix: !e.target.checked,
                })
              }
            />
            允许商家排除不存在的组合
          </label>
          {this.state.hgType === "PHYSICAL" && (
            <label className={styles.checkbox}>
              <input
                type="checkbox"
                checked={hgDraft.hgAllowCustomDimension}
                disabled={hgDraft.hgDisableSaleDimensions}
                onChange={hgValue("hgAllowCustomDimension")}
              />
              允许商家添加商品专属规格名称
            </label>
          )}
          <p className={styles.muted}>
            价格及库存按 SKU 独立管理。规格值是否可关联图片，由各销售属性配置。
          </p>
          <label className={styles.field}>
            排除继承属性（每行一个 ID）
            <textarea
              data-hg-template-field="excludeIds"
              rows={3}
              value={hgDraft.hgExcludeText}
              onChange={hgValue("hgExcludeText")}
            />
          </label>
        </fieldset>
        {this.renderScale()}
      </>
    );
  }

  renderConfig(hgRow, hgDisabled) {
    if (!hgRow)
      return (
        <p className={styles.muted}>选择列表中的属性，查看或调整它的配置。</p>
      );
    const hgDraft = this.hgDraft();
    // 排序下拉从属性的角色分区取位置；在筛选页打开配置也使用同一组顺序。
    const hgRows = this.hgRows().filter(({ kind }) => hgTemplateSection(kind) === hgTemplateSection(hgRow.kind));
    const hgPosition = hgRows.findIndex(({ attributeId }) => attributeId === hgRow.attributeId);
    return (
      <HGCommerceTemplateConfig
        key={`${hgRow.attributeId}-${hgDraft.hgInline}`}
        hgRow={hgRow}
        hgInline={hgDraft.hgInline}
        hgDisabled={hgDisabled}
        hgCompiled={this.state.hgEditor.latest.attributes.find(
          ({ attributeId }) => attributeId === hgRow.attributeId
        )}
        hgCanReadDictionary={this.hgCan(HG_PERMISSIONS.MALL_ATTRIBUTE_READ)}
        hgSaleCapacity={
          !hgDraft.hgDisableSaleDimensions &&
          this.hgRows().filter(({ kind }) => kind === "sale").length <
            (Number(hgDraft.hgMaxSaleDimensions) || 5)
        }
        hgOnPatch={(hgPatch) => this.hgPatchRow(hgRow.attributeId, hgPatch)}
        hgOrderRows={hgRows}
        hgPosition={hgPosition}
        hgOnPosition={(hgTo) => this.hgMove(hgRows, hgPosition, hgTo, true)}
        hgOnRemove={() => this.hgRemove(hgRow)}
      />
    );
  }

  /** 顺序导航复用左侧入口；首末步保留按钮位置并禁用无效方向。 */
  renderStepButtons(hgStep, hgLocked) {
    return (
      <div className={editor.stepButtons} aria-label="切换模板步骤">
        <button
          type="button"
          className={styles.secondary}
          title={hgStepBackMessage}
          disabled={hgLocked || hgStep === 0}
          onClick={() => this.hgOpenSection(hgTemplateSections[hgStep - 1][0])}
        >
          上一步
        </button>
        <span className={styles.muted}>第 {hgStep + 1} / {hgTemplateSections.length} 步</span>
        <button
          type="button"
          className={styles.primary}
          disabled={hgLocked || hgStep === hgTemplateSections.length - 1}
          onClick={() => this.hgOpenSection(hgTemplateSections[hgStep + 1][0])}
        >
          下一步
        </button>
      </div>
    );
  }

  renderWorkspace() {
    const {
      hgSection,
      hgSelected,
      hgEditor,
      hgPreview,
      hgValidating,
      hgConfigOpen,
      hgCommand,
      hgPublished,
    } = this.state;
    const hgDisabled =
      !!hgCommand ||
      !!this.state.hgConfirmation ||
      !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE);
    const hgRows = this.hgRows();
    const hgRow = hgRows.find(({ attributeId }) => attributeId === hgSelected);
    const hgShowingAttributes = ["base", "detail", "sale", "filter"].includes(
      hgSection
    );
    const hgStep = hgTemplateSections.findIndex(([hgID]) => hgID === hgSection);
    const hgTitle = hgTemplateSections[hgStep][1];
    const hgLocked = !!hgCommand || !!this.state.hgConfirmation; // 发布确认期间保持工作区步骤不变。
    return (
      <div className={editor.workspace}>
        <HGSteps
          className={editor.navigation}
          ariaLabel="模板配置分区"
          orientation="vertical"
          current={hgStep}
          disabled={hgLocked}
          items={hgTemplateSections.map(([hgID, hgText], hgIndex) => ({
            key: hgID,
            title: hgText,
            tooltip: hgIndex < hgStep ? hgStepBackMessage : undefined,
          }))}
          onChange={(hgIndex) => this.hgOpenSection(hgTemplateSections[hgIndex][0])}
        />
        <section className={`${editor.panel} ${styles.stack}`}>
          <h2 tabIndex={-1} ref={this.hgStage}>
            {hgTitle}
          </h2>
          {hgShowingAttributes && this.renderTable(hgRows, hgDisabled)}
          {hgSection === "policy" && this.renderPolicy(hgDisabled)}
          {hgSection === "preview" && !hgPreview && (
            <p>
              {hgValidating
                ? "正在编译商家表单…"
                : "请先通过服务端校验，获取本层和继承规则的有效配置。"}
            </p>
          )}
          {hgPreview && (
            <div hidden={hgSection !== "preview"}>
              {this.state.hgPreviewEdit !== hgEditor.edit && (
                <p className={editor.warning}>
                  此预览来自最近一次成功编译，当前修改还未同步。
                </p>
              )}
              <HGCommerceTemplatePreview hgTemplate={hgPreview} />
            </div>
          )}
          {hgSection === "history" && (
            <HGCommerceTemplateVersions
              hgCategoryID={hgEditor.latest.categoryId}
              hgType={hgEditor.latest.productType}
              hgPublished={hgPublished}
              hgCanRestore={
                !hgDisabled &&
                !this.state.hgSaving &&
                this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_RESTORE)
              }
              hgOnRestore={this.hgRestore}
            />
          )}
          {this.renderStepButtons(hgStep, hgLocked)}
        </section>
        <aside
          className={`${editor.panel} ${editor.desktopConfig} ${styles.stack}`}
          ref={this.hgAside}
          aria-label="当前属性配置"
        >
          {!hgConfigOpen &&
            this.renderConfig(hgShowingAttributes ? hgRow : null, hgDisabled)}
        </aside>
        <dialog
          className={`${editor.dialog} ${editor.drawer}`}
          ref={this.hgConfigDialog}
          aria-label="当前属性配置"
          onClose={() =>
            this.setState({ hgConfigOpen: false }, () =>
              this.hgActionTrigger?.focus()
            )
          }
        >
          <button
            type="button"
            className={styles.secondary}
            onClick={() => this.hgConfigDialog.current.close()}
          >
            关闭配置
          </button>
          {hgConfigOpen && this.renderConfig(hgRow, hgDisabled)}
        </dialog>
        {this.state.hgPickerRole &&
          !hgDisabled &&
          this.hgCan(HG_PERMISSIONS.MALL_ATTRIBUTE_READ) && (
            <HGCommerceTemplatePicker
              hgRole={this.state.hgPickerRole}
              hgBound={
                new Set(
                  hgEditor.draft.hgBindings.map(
                    ({ attributeId }) => attributeId
                  )
                )
              }
              hgForced={
                new Set(
                  this.state.hgInherited
                    .filter(({ forced }) => forced)
                    .map(({ attributeId }) => attributeId)
                )
              }
              hgRemaining={
                hgTemplateAttributeLimit - hgEditor.draft.hgBindings.length
              }
              hgOnAdd={this.hgAdd}
              hgOnClose={() =>
                this.setState({ hgPickerRole: "" }, () =>
                  this.hgActionTrigger?.focus()
                )
              }
            />
          )}
      </div>
    );
  }

  renderFooter() {
    const {
      hgEditor,
      hgSaving,
      hgValidating,
      hgCommand,
      hgConflict,
      hgStatus,
      hgIssue,
    } = this.state;
    const hgCanEdit =
      this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_UPDATE) &&
      (!hgEditor.restoreVersion ||
        this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_RESTORE));
    const hgCanValidate = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_VALIDATE);
    const hgCanPublish = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_PUBLISH);
    const hgWorking = !!hgCommand || !!this.state.hgConfirmation;
    const hgDirty = this.hgDirty();
    return (
      <footer className={editor.footer}>
        {hgIssue && (
          <button
            type="button"
            className={styles.danger}
            onClick={this.hgOpenIssue}
          >
            定位：{hgIssue.message}
          </button>
        )}
        <span role="status">
          {hgSaving
            ? "正在保存草稿…"
            : hgValidating
            ? "正在编译模板…"
            : hgStatus ||
              (hgDirty
                ? "有未保存修改"
                : hgCanEdit
                ? "修改将自动保存"
                : "当前仅可查看")}
        </span>
        <div className={styles.row}>
          {hgConflict && hgCanEdit && (
            <button
              type="button"
              className={styles.secondary}
              disabled={hgWorking || hgSaving}
              onClick={() => {
                if (
                  window.confirm(
                    "保留本页完整配置并读取最新修订号？下次保存会替换服务器当前工作稿。"
                  )
                )
                  void this.hgLoad(this.state.hgType, true);
              }}
            >
              保留本页输入
            </button>
          )}
          <button
            type="button"
            className={styles.secondary}
            disabled={hgWorking || hgSaving}
            onClick={() => this.hgSwitch(this.state.hgType)}
          >
            重新读取
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={
              !hgCanEdit ||
              hgWorking ||
              hgSaving ||
              hgConflict ||
              (!hgDirty && hgEditor.latest.published)
            }
            onClick={() => {
              this.hgRetries = 0;
              void this.hgSave(true).catch(() => {});
            }}
          >
            保存草稿
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={!hgCanValidate || hgWorking || hgValidating || hgConflict}
            onClick={() => {
              if (this.state.hgSection === "preview") void this.hgCheck();
              else this.hgOpenSection("preview");
            }}
          >
            校验并预览
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={
              !hgCanPublish ||
              !hgCanValidate ||
              (hgDirty && (!hgCanEdit || this.hgPauseRebasedDraft)) ||
              hgWorking ||
              hgConflict ||
              (!hgDirty &&
                (hgEditor.latest.published || !hgEditor.latest.templateVersion))
            }
            title={!hgCanPublish ? "需要 mall:template:publish" : undefined}
            onClick={this.hgPreparePublish}
          >
            发布模板
          </button>
        </div>
      </footer>
    );
  }

  renderPublishDialog() {
    const { hgConfirmation, hgCommand } = this.state;
    return (
      <dialog
        ref={this.hgPublishDialog}
        className={editor.dialog}
        aria-label="发布模板确认"
        onCancel={(e) => {
          if (hgCommand === "publish") e.preventDefault();
        }}
        onClose={() =>
          this.setState({ hgConfirmation: null }, () =>
            this.hgActionTrigger?.focus()
          )
        }
      >
        {hgConfirmation && (
          <>
            <h2>
              发布 V{hgConfirmation.hgLatest.templateVersion} · 修订{" "}
              {hgConfirmation.hgLatest.draftRevision || 0}
            </h2>
            <p>
              对比
              {hgConfirmation.hgBefore
                ? `当前线上 V${hgConfirmation.hgBefore.templateVersion}`
                : "尚无发布版本"}
            </p>
            <HGCommerceTemplateDiff
              hgBefore={hgConfirmation.hgBefore}
              hgAfter={hgConfirmation.hgAfter}
            />
            <div className={editor.dialogFooter}>
              <button
                type="button"
                className={styles.secondary}
                autoFocus
                disabled={hgCommand === "publish"}
                onClick={() => this.hgPublishDialog.current.close()}
              >
                取消
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={
                  !!hgCommand ||
                  !this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_PUBLISH)
                }
                onClick={this.hgPublish}
              >
                确认发布此修订
              </button>
            </div>
          </>
        )}
      </dialog>
    );
  }

  render() {
    const { hgEditor, hgLoading, hgError } = this.state;
    const hgCanRead = this.hgCan(HG_PERMISSIONS.MALL_TEMPLATE_READ);
    const hgActor = this.context?.snapshot?.user_id;
    const hgReady =
      hgCanRead &&
      (!this.hgActor || hgActor === this.hgActor) &&
      !hgLoading &&
      hgEditor &&
      hgEditor.latest.categoryId === this.props.params?.categoryId &&
      hgEditor.latest.productType === this.state.hgType;
    return (
      <main
        className={`${styles.studio} ${editor.page}`}
        aria-label="类目属性模板编辑器"
      >
        <HGCommerceUnsavedGuard
          hgHasUnsaved={this.hgHasUnsaved}
          hgMessage={hgLeaveMessage}
        />
        {hgCanRead && (!this.hgActor || hgActor === this.hgActor)
          ? this.renderHeader()
          : this.renderReadAccess()}
        {hgCanRead && hgLoading && <p role="status">正在读取类目模板…</p>}
        {hgCanRead && hgError && (
          <p role="alert" className={styles.error}>
            {hgError}
          </p>
        )}
        {hgReady && (
          <>
            {this.renderWorkspace()}
            {this.renderFooter()}
            {this.renderPublishDialog()}
          </>
        )}
        {hgCanRead && !hgReady && !hgLoading && hgError && (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => this.hgLoad(this.state.hgType)}
          >
            重试读取
          </button>
        )}
      </main>
    );
  }
}
