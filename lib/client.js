window.__ModuleLoader__.load({
	id: "dsh-model-dispatch",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let react_dom = require("react-dom");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		//#region lib/shared.js
		/**
		* Shared types and pure helpers (host + client safe).
		*/
		/** Settings namespace string (must match host registration). */
		const MODEL_SWITCH_NS = "model-switch";
		/** Resolve a route to an explicit selection, or undefined when following main. */
		function resolveCustomSelection(route) {
			if (route?.mode !== "custom") return void 0;
			const selection = route.selection;
			if (selection === void 0) return void 0;
			const provider = selection.provider.trim();
			const model = selection.model.trim();
			if (provider.length === 0 || model.length === 0) return void 0;
			const effort = selection.reasoningEffort?.trim();
			return {
				provider,
				model,
				...effort !== void 0 && effort.length > 0 ? { reasoningEffort: effort } : {}
			};
		}
		/** Route identity, including the explicit effort (undefined means provider default). */
		function sameSelection(a, b) {
			return a === b || a != null && b != null && a.provider === b.provider && a.model === b.model && a.reasoningEffort === b.reasoningEffort;
		}
		//#endregion
		//#region lib/client/locales.js
		/** Locale copy for dsh-model-dispatch. */
		const zh = {
			nav: "模型切换",
			title: "模型切换",
			mainTitle: "新会话默认模型",
			mainHint: "聊天中切换模型不会改动此设置。",
			mainUnavailable: "主模型默认设置暂不可用。仍可在聊天栏为当前会话选模。",
			subagentTitle: "子代理默认模型",
			subagentHint: "会话内的子代理选择优先于此设置。",
			planPlanningTitle: "制定计划模型",
			planPlanningHint: "单独选模时，退出计划后恢复原主模型和思考强度。跟随主模型时，保留计划中手动改选的模型。",
			modeFollow: "跟随主模型",
			effortLabel: "思考强度",
			effortDefault: "提供方默认",
			triggerFallback: "选择模型",
			triggerSelectAria: "选择模型",
			menuAria: "模型与推理档位",
			modelOptionsLabel: "模型附加选项",
			statusLoading: "加载中…",
			emptyModels: "暂无可用模型",
			emptyEfforts: "此模型不支持调整思考强度",
			retry: "重试",
			noSession: "请先打开一个普通会话以加载模型列表。",
			loadError: "无法加载模型列表",
			saveError: "保存失败",
			unavailable: "设置暂不可用：DSH 未提供 model-switch 的设置表单。请完全退出并重新打开 DSH；仍不可用时请更新插件或反馈问题。",
			planHeader: "计划待审",
			planDiscuss: "去聊天里说",
			planDecline: "拒绝",
			planApprove: "确认执行",
			planModelLabel: "执行将恢复主模型",
			planKeepsModel: "执行沿用当前模型",
			sessionPickerAria: "选择本会话的子代理模型",
			sessionPickerDefault: "子代理：默认",
			codeCopy: "复制代码",
			codeCopied: "已复制",
			footnotes: "脚注",
			searchPlaceholder: "搜索模型或提供方…",
			noResults: "没有匹配的模型，试试其他关键词",
			favorites: "收藏",
			recentModels: "最近使用",
			favoriteChoice: "收藏 {name}",
			unfavoriteChoice: "取消收藏 {name}",
			favoriteAdded: "已收藏 {name}",
			favoriteRemoved: "已取消收藏 {name}",
			favoritesFull: "收藏已满（最多 40 个）",
			effortDefaultShort: "默认",
			staleEffort: "收藏的强度 {effort} 已不可用，已改用默认强度。",
			staleEffortChip: "此强度已不可用",
			catalogPartial: "部分提供方未能加载",
			routeMissing: "当前模型不在此提供方的已加载目录中，请从正确的提供方分组重新选择。",
			chatMainRole: "主模型",
			chatSubagentRole: "子代理",
			chatChildRole: "此子代理",
			childScope: "更新此子代理的模型锁：它之后的请求和新的嵌套委派都使用所选模型。",
			childModelUnavailable: "此子代理不支持在这里换模型",
			paneBack: "返回",
			nativePaneFailed: "此选项未能加载。",
			panelModel: "锁定模型",
			panelLock: "模型锁",
			sessionSource: "本会话选择",
			defaultSource: "设置默认",
			followingMain: "跟随主模型",
			mainScope: "仅作用于当前会话，新会话继续使用设置页保存的默认模型。",
			subagentScope: "仅影响当前会话之后新启动的子代理，已创建的子代理及其嵌套委派保持锁定模型。",
			cancel: "取消",
			applySelection: "应用",
			done: "完成",
			applyModel: "应用模型",
			teamImmediate: "立即生效",
			teamConfirmOff: "关闭需确认",
			routeUnavailable: "无法确认路由保护，请重启 DSH 后重试",
			routeUnverified: "选择已保存；启动子代理时验证并锁定",
			routeUnverifiedShort: "待验证",
			routeSessionMissing: "会话不存在或暂不可用",
			planMainLoadError: "无法读取原主模型",
			routeReady: "新子代理按此选择锁定",
			routeLocked: "已锁定",
			routeBlocked: "请求已阻止",
			routeConfirm: "确认历史子代理模型",
			routeConfirmHint: "确认后保留原上下文继续；此子代理之后始终使用该模型。",
			routeConfirmRequired: "待确认模型，已暂停请求",
			routeExpected: "用户指定",
			routeActual: "最近放行请求",
			routeNoRequest: "尚未放行请求",
			routeSource: "选择来源",
			routeInherited: "继承父子代理锁定",
			routeConfirmed: "用户确认",
			routeConflict: "已忽略工具或预设的冲突选模",
			saved: "已保存",
			statusSaving: "保存中…",
			seamWarning: "功能已降级",
			seamLockPaused: "子代理派发已暂停：DSH 缺少插件需要的接缝，模型锁无法生效。",
			seamLockStrict: "模型锁按保守方式运行：DSH 的事件数据与预期不符，子代理的压缩请求按严格规则检查，可能被拦下。",
			seamPlanOff: "计划自动换模已关闭：DSH 缺少插件需要的接缝。计划模式照常可用，但不再自动切换模型。",
			seamPlanLate: "计划自动换模按保守方式运行：DSH 的数据与预期不符，进入计划或批准计划后，模型可能晚一步切换。",
			seamChatOff: "聊天栏模型芯片未加载：DSH 缺少插件需要的服务，已改用 DSH 原生模型选择。子代理模型锁仍由宿主执行。",
			seamChildModelOff: "“此子代理”芯片只读：DSH 缺少插件需要的接缝，无法在子代理自己的会话里给它换模型。子代理模型锁仍由宿主执行。",
			seamNativeOptionsOff: "聊天栏模型菜单不显示 DSH 原生附加选项（如“智能体团队协作”）：DSH 缺少插件读取这些选项需要的接缝。模型切换不受影响。",
			seamHint: "可能是 DSH 升级改动了接口，请更新插件或反馈问题。",
			seamMissing: "缺少：",
			seamMismatched: "数据格式不符：",
			seamsUnavailable: "无法读取宿主接缝检查结果"
		};
		const en = {
			nav: "Model switch",
			title: "Model switch",
			mainTitle: "New session default",
			mainHint: "Model changes in a chat leave this default unchanged.",
			mainUnavailable: "The main model default is unavailable. You can still select a model in the current chat.",
			subagentTitle: "Subagent default",
			subagentHint: "A chat’s subagent selection overrides this default.",
			planPlanningTitle: "Planning model",
			planPlanningHint: "A separate planning model switches back to your main model and effort on exit. Following the main model keeps any changes you made during planning.",
			modeFollow: "Follow main model",
			effortLabel: "Reasoning effort",
			effortDefault: "Provider default",
			triggerFallback: "Select model",
			triggerSelectAria: "Select model",
			menuAria: "Model and reasoning effort",
			modelOptionsLabel: "Additional model options",
			statusLoading: "Loading…",
			emptyModels: "No models available",
			emptyEfforts: "No reasoning efforts for this model",
			retry: "Retry",
			noSession: "Open an ordinary session to load the model catalog.",
			loadError: "Failed to load models",
			saveError: "Failed to save",
			unavailable: "Settings are unavailable: DSH did not provide the model-switch settings form. Quit and reopen DSH; if it persists, update the plugin or report an issue.",
			planHeader: "Plan awaiting review",
			planDiscuss: "Discuss in chat",
			planDecline: "Decline",
			planApprove: "Approve",
			planModelLabel: "Execution restores main model",
			planKeepsModel: "Execution keeps the current model",
			sessionPickerAria: "Pick this session’s subagent model",
			sessionPickerDefault: "Subagents: default",
			codeCopy: "Copy code",
			codeCopied: "Copied",
			footnotes: "Footnotes",
			searchPlaceholder: "Search models or providers…",
			noResults: "No matching models. Try another search.",
			favorites: "Favorites",
			recentModels: "Recently used",
			favoriteChoice: "Add {name} to favorites",
			unfavoriteChoice: "Remove {name} from favorites",
			favoriteAdded: "Added {name} to favorites",
			favoriteRemoved: "Removed {name} from favorites",
			favoritesFull: "Favorites are full (40 max)",
			effortDefaultShort: "Default",
			staleEffort: "The saved effort {effort} is no longer available; using the default.",
			staleEffortChip: "This effort is no longer available",
			catalogPartial: "Some providers could not load",
			routeMissing: "This model is not in the loaded catalog for its provider. Select it from the correct provider group.",
			chatMainRole: "Main",
			chatSubagentRole: "Subagent",
			chatChildRole: "This subagent",
			childScope: "Updates this subagent’s model lock: its later requests and new nested delegations use the selected model.",
			childModelUnavailable: "This subagent’s model cannot be changed here",
			paneBack: "Back",
			nativePaneFailed: "This option failed to load.",
			panelModel: "Locked model",
			panelLock: "Model lock",
			sessionSource: "This session",
			defaultSource: "Settings default",
			followingMain: "Follows main",
			mainScope: "Applies only to this session. New conversations keep the default saved in settings.",
			subagentScope: "Applies only to subagents started later in this conversation. Running subagents keep their model.",
			cancel: "Cancel",
			applySelection: "Apply",
			done: "Done",
			applyModel: "Apply Model",
			teamImmediate: "Applies immediately",
			teamConfirmOff: "Confirm to turn off",
			routeUnavailable: "Routing protection unavailable; restart DSH and retry",
			routeUnverified: "Selection saved; verified and locked when a subagent starts",
			routeUnverifiedShort: "Unverified",
			routeSessionMissing: "Session does not exist or is unavailable",
			planMainLoadError: "Could not load the original main model",
			routeReady: "New subagents will be locked to this selection",
			routeLocked: "Locked",
			routeBlocked: "Requests blocked",
			routeConfirm: "Confirm historical subagent model",
			routeConfirmHint: "Keeps existing context. This subagent will always use the confirmed model.",
			routeConfirmRequired: "Model confirmation required; requests paused",
			routeExpected: "User selection",
			routeActual: "Last admitted request",
			routeNoRequest: "No request admitted yet",
			routeSource: "Selection source",
			routeInherited: "Parent subagent lock",
			routeConfirmed: "User confirmation",
			routeConflict: "Conflicting tool or preset selection ignored",
			saved: "Saved",
			statusSaving: "Saving…",
			seamWarning: "Degraded",
			seamLockPaused: "Subagent dispatch is paused: DSH is missing host seams the model lock needs.",
			seamLockStrict: "The model lock runs conservatively: DSH event data has an unexpected shape, so subagent compaction requests are checked strictly and may be blocked.",
			seamPlanOff: "Plan auto-switch is off: DSH is missing host seams it needs. Plan mode still works but no longer switches models.",
			seamPlanLate: "Plan auto-switch runs conservatively: DSH data has an unexpected shape, so the model may switch one step later when a plan starts or is approved.",
			seamChatOff: "The chat model chips did not load: DSH is missing services they need, so the native DSH model picker is shown. The host still enforces the subagent model lock.",
			seamChildModelOff: "The “This subagent” chip is read-only: DSH is missing a host seam it needs, so a subagent’s model cannot be changed from its own session. The host still enforces the subagent model lock.",
			seamNativeOptionsOff: "The chat model menu shows no native DSH options (such as “Agent teamwork”): DSH is missing host seams the plugin needs to read them. Model switching still works.",
			seamHint: "A DSH update may have changed these interfaces; update the plugin or report an issue.",
			seamMissing: "Missing: ",
			seamMismatched: "Unexpected data: ",
			seamsUnavailable: "Cannot read the host seam check"
		};
		//#endregion
		//#region lib/client/config-store.js
		/**
		* Browser mirror of the host `model-switch` settings namespace.
		*
		* The host serves plugin namespaces through the `configForms` service
		* (dsh-client-ui-settings); this store is a stable snapshot wrapper over the
		* namespace's `ConfigForm` controller.
		*/
		const EMPTY$1 = {};
		/**
		* Strip own-properties whose value is `undefined`.
		*
		* The `settings/mutate` strict JSON codec rejects ops whose `value` contains
		* explicit `undefined` members (e.g. `{ mode: 'follow-main', selection:
		* undefined }` produced by the settings UI), failing with
		* `client api:settings/mutate rejected "ops"`. A JSON round-trip drops them.
		*/
		function toJsonValue(value) {
			return JSON.parse(JSON.stringify(value));
		}
		/** Reactive config store over the client `configForms` namespace controller. */
		var ConfigStore = class {
			form;
			lastRaw;
			lastView = {
				status: "loading",
				value: EMPTY$1,
				error: null
			};
			constructor(form) {
				this.form = form;
			}
			getSnapshot() {
				const raw = this.form.getSnapshot();
				if (raw === this.lastRaw) return this.lastView;
				this.lastRaw = raw;
				if (raw.status === "unavailable") this.lastView = {
					status: "error",
					value: raw.value ?? EMPTY$1,
					error: "unavailable"
				};
				else this.lastView = {
					status: raw.status,
					value: raw.value ?? EMPTY$1,
					error: null
				};
				return this.lastView;
			}
			subscribe(listener) {
				return this.form.subscribe(listener);
			}
			/**
			* Persist one route field. `ConfigForm.set` is one field per call and
			* fences the write with the latest known namespace revision.
			*/
			async saveRoute(field, next) {
				if (!await this.form.set(field, toJsonValue(next))) throw new Error("settings write rejected");
			}
		};
		/** Reactive store over the native `agent-default-model` entry config. */
		var MainModelStore = class {
			form;
			lastRaw;
			lastView = {
				status: "loading",
				value: void 0,
				error: null
			};
			constructor(form) {
				this.form = form;
			}
			getSnapshot() {
				const raw = this.form.getSnapshot();
				if (raw === this.lastRaw) return this.lastView;
				this.lastRaw = raw;
				if (raw.status === "unavailable") this.lastView = {
					status: "error",
					value: raw.value,
					error: "unavailable"
				};
				else this.lastView = {
					status: raw.status,
					value: raw.value,
					error: null
				};
				return this.lastView;
			}
			subscribe(listener) {
				return this.form.subscribe(listener);
			}
			/**
			* Persist the whole default selection. The entry's volatile fields are flat
			* (`provider` / `model` / `reasoningEffort`), so one atomic mutate carries
			* all three; clearing the effort re-inherits the composition layer.
			*/
			async save(next) {
				const ops = [
					{
						op: "set",
						path: ["provider"],
						value: next.provider
					},
					{
						op: "set",
						path: ["model"],
						value: next.model
					},
					next.reasoningEffort === void 0 ? {
						op: "unset",
						path: ["reasoningEffort"]
					} : {
						op: "set",
						path: ["reasoningEffort"],
						value: next.reasoningEffort
					}
				];
				if (!await this.form.mutate(ops)) throw new Error("settings write rejected");
			}
		};
		//#endregion
		//#region lib/client/model-preferences.js
		const KEY = "dsh-model-switch/picker-v2";
		/** Read only to migrate; never written, so an older plugin keeps its own shortcuts. */
		const LEGACY_KEY = "dsh-model-switch/picker-v1";
		const MAX_HISTORY = 100;
		const RECENT_LIMIT = 6;
		const EMPTY = {
			favorites: [],
			history: []
		};
		const modelKey = (value) => JSON.stringify([value.provider, value.model]);
		const choiceKey = (provider, model, effort) => JSON.stringify([
			provider,
			model,
			effort
		]);
		const effortOf = (value) => value.reasoningEffort ?? null;
		const sameModel = (a, b) => a.provider === b.provider && a.model === b.model;
		function tuple(value) {
			if (!Array.isArray(value) || value.length < 2 || value.length > 3) return void 0;
			const [provider, model, effort] = value;
			if (typeof provider !== "string" || typeof model !== "string" || provider.length === 0 || model.length === 0) return void 0;
			if (value.length === 2) return {
				provider,
				model
			};
			if (effort !== null && (typeof effort !== "string" || effort.length === 0)) return void 0;
			return {
				provider,
				model,
				effort
			};
		}
		function normalize(favorites, history) {
			const combos = /* @__PURE__ */ new Set();
			const savedFavorites = [];
			for (const item of favorites) {
				const choice = tuple(item);
				if (choice?.effort === void 0 || savedFavorites.length === 40) continue;
				const key = choiceKey(choice.provider, choice.model, choice.effort);
				if (combos.has(key)) continue;
				combos.add(key);
				savedFavorites.push({
					provider: choice.provider,
					model: choice.model,
					effort: choice.effort
				});
			}
			const models = /* @__PURE__ */ new Set();
			const savedHistory = [];
			for (const item of history) {
				const choice = tuple(item);
				if (choice === void 0 || models.has(modelKey(choice)) || savedHistory.length === MAX_HISTORY) continue;
				models.add(modelKey(choice));
				savedHistory.push(choice);
			}
			return {
				favorites: savedFavorites,
				history: savedHistory
			};
		}
		const list = (value) => Array.isArray(value) ? value : [];
		/** v1 saved model keys only: favorites keep the provider default, recents keep no effort record. */
		function migrate(raw) {
			if (raw === null) return EMPTY;
			const data = JSON.parse(raw);
			const legacy = (value) => list(value).flatMap((item) => {
				if (typeof item !== "string") return [];
				try {
					const parsed = JSON.parse(item);
					return Array.isArray(parsed) && parsed.length === 2 ? [parsed] : [];
				} catch {
					return [];
				}
			});
			return normalize(legacy(data?.favorites).map((item) => [...item, null]), legacy(data?.recent));
		}
		function read() {
			try {
				const raw = localStorage.getItem(KEY);
				if (raw === null) return migrate(localStorage.getItem(LEGACY_KEY));
				const data = JSON.parse(raw);
				return normalize(list(data?.favorites), list(data?.history));
			} catch {
				return EMPTY;
			}
		}
		function serialize(value) {
			return JSON.stringify({
				version: 2,
				favorites: value.favorites.map((item) => [
					item.provider,
					item.model,
					item.effort
				]),
				history: value.history.map((item) => item.effort === void 0 ? [item.provider, item.model] : [
					item.provider,
					item.model,
					item.effort
				])
			});
		}
		let snapshot = EMPTY;
		let initialized = false;
		const listeners = /* @__PURE__ */ new Set();
		function initialize() {
			if (initialized || typeof window === "undefined") return;
			initialized = true;
			snapshot = read();
			window.addEventListener("storage", (event) => {
				if (event.key !== KEY && event.key !== null) return;
				snapshot = read();
				for (const notify of listeners) notify();
			});
		}
		function publish(next) {
			snapshot = next;
			try {
				localStorage.setItem(KEY, serialize(next));
			} catch {}
			for (const notify of listeners) notify();
		}
		const modelPreferences = {
			getSnapshot: () => {
				initialize();
				return snapshot;
			},
			subscribe: (notify) => {
				initialize();
				listeners.add(notify);
				return () => {
					listeners.delete(notify);
				};
			},
			/** Adds or removes one exact model + effort; returns false when a new favorite would exceed the limit. */
			toggleFavorite(value) {
				initialize();
				const effort = effortOf(value);
				const key = choiceKey(value.provider, value.model, effort);
				const saved = snapshot.favorites.some((item) => choiceKey(item.provider, item.model, item.effort) === key);
				if (!saved && snapshot.favorites.length >= 40) return false;
				publish({
					...snapshot,
					favorites: saved ? snapshot.favorites.filter((item) => choiceKey(item.provider, item.model, item.effort) !== key) : [...snapshot.favorites, {
						provider: value.provider,
						model: value.model,
						effort
					}]
				});
				return true;
			},
			/** Records an applied selection: it becomes the newest recent and this model's last effort. */
			remember(value) {
				initialize();
				publish({
					...snapshot,
					history: [{
						provider: value.provider,
						model: value.model,
						effort: effortOf(value)
					}, ...snapshot.history.filter((item) => !sameModel(item, value))].slice(0, MAX_HISTORY)
				});
			}
		};
		function hasFavorite(preferences, provider, model, effort) {
			return preferences.favorites.some((item) => item.provider === provider && item.model === model && item.effort === effort);
		}
		const isFavorite = (preferences, value) => hasFavorite(preferences, value.provider, value.model, effortOf(value));
		/**
		* Effort for a model picked by name: the effort last applied with it when the
		* model still supports it, otherwise the adapter default. Undefined means the
		* provider default.
		*/
		function startingEffort(preferences, choice) {
			const last = preferences.history.find((item) => sameModel(item, choice))?.effort;
			if (last === null) return void 0;
			if (last !== void 0 && choice.reasoning?.efforts.some((level) => level.id === last)) return last;
			return choice.reasoning?.defaultEffort;
		}
		/** Saved efforts in the model's own order; provider default first, unsupported ones last. */
		function chips(choice, efforts, defaultName) {
			const supported = choice.reasoning?.efforts ?? [];
			const result = [];
			if (supported.length > 0 && efforts.includes(null)) result.push({
				effort: null,
				name: defaultName,
				stale: false
			});
			for (const level of supported) if (efforts.includes(level.id)) result.push({
				effort: level.id,
				name: level.name,
				stale: false
			});
			for (const effort of efforts) if (effort !== null && !supported.some((level) => level.id === effort)) result.push({
				effort,
				name: effort,
				stale: true
			});
			return result;
		}
		/** One row per favorited model, in catalog order; models absent from the catalog stay hidden but saved. */
		function favoriteRows(preferences, choices, defaultName) {
			return choices.flatMap((choice) => {
				const saved = preferences.favorites.filter((item) => sameModel(item, choice));
				if (saved.length === 0) return [];
				const modelFavorite = (choice.reasoning?.efforts.length ?? 0) === 0 && saved.some((item) => item.effort === null);
				return [{
					choice,
					chips: chips(choice, saved.map((item) => item.effort), defaultName),
					...modelFavorite ? { modelFavorite } : {}
				}];
			});
		}
		/** The last applied models with their efforts, skipping combinations already in favorites. */
		function recentRows(preferences, choices, defaultName) {
			return preferences.history.slice(0, RECENT_LIMIT).flatMap((entry) => {
				if (entry.effort !== void 0 && hasFavorite(preferences, entry.provider, entry.model, entry.effort)) return [];
				const choice = choices.find((item) => sameModel(item, entry));
				if (choice === void 0) return [];
				return [{
					choice,
					chips: entry.effort === void 0 ? [] : chips(choice, [entry.effort], defaultName).filter((chip) => !chip.stale)
				}];
			});
		}
		//#endregion
		//#region lib/client/menu-position.js
		/** Where a model menu sits beside its trigger, and how it follows the trigger while open. */
		/**
		* The menu is up to 360px wide and 520px tall, at least 160px tall, 8px from
		* the trigger and 12px inside the viewport. `top` opens upwards when 240px or
		* more is free above, or more is free above than below; `bottom` opens
		* downwards unless less than 240px is free below and more is free above.
		*/
		function menuPlacement(trigger, viewport, placement) {
			const width = Math.min(360, viewport.width - 24);
			const above = trigger.top - 12;
			const below = viewport.height - trigger.bottom - 12;
			const upwards = placement === "top" ? above >= 240 || above > below : below < 240 && above > below;
			const height = Math.min(520, upwards ? above : below);
			return {
				left: Math.max(12, Math.min(placement === "top" ? trigger.right - width : trigger.left, viewport.width - width - 12)),
				top: upwards ? trigger.top - 8 : trigger.bottom + 8,
				height: Math.max(160, height),
				upwards
			};
		}
		/**
		* Places an open menu beside its trigger and keeps it there. A scroll outside
		* the menu or a resize repositions it, once per animation frame; a scroll alone
		* never closes it, since the conversation scrolls itself while a reply streams.
		* It closes once the trigger has unmounted, is outside the viewport, or is
		* clipped away by a scrolling ancestor; an IntersectionObserver reports the
		* last, and without one only the viewport counts. Returns the cleanup, which
		* also cancels a pending frame.
		*/
		function followTrigger(anchor) {
			let shown;
			let frame;
			let observer;
			let stopped = false;
			const show = (box, viewport) => {
				const next = menuPlacement(box, viewport, anchor.placement);
				if (shown !== void 0 && next.left === shown.left && next.top === shown.top && next.height === shown.height && next.upwards === shown.upwards) return;
				shown = next;
				anchor.place(next);
			};
			const update = () => {
				frame = void 0;
				const trigger = anchor.trigger();
				const box = trigger?.isConnected ? trigger.getBoundingClientRect() : void 0;
				const viewport = {
					width: window.innerWidth,
					height: window.innerHeight
				};
				if (box === void 0 || box.bottom <= 0 || box.top >= viewport.height || box.right <= 0 || box.left >= viewport.width) anchor.close();
				else show(box, viewport);
			};
			const schedule = () => {
				if (frame === void 0) frame = requestAnimationFrame(update);
			};
			const scrolled = (event) => {
				if (!anchor.menu()?.contains(event.target)) schedule();
			};
			const trigger = anchor.trigger();
			if (trigger !== null) {
				show(trigger.getBoundingClientRect(), {
					width: window.innerWidth,
					height: window.innerHeight
				});
				if (typeof IntersectionObserver === "function") {
					observer = new IntersectionObserver((entries) => {
						if (!stopped && entries.at(-1)?.isIntersecting === false) anchor.close();
					});
					observer.observe(trigger);
				}
			}
			document.addEventListener("scroll", scrolled, true);
			window.addEventListener("resize", schedule);
			return () => {
				stopped = true;
				if (frame !== void 0) cancelAnimationFrame(frame);
				observer?.disconnect();
				document.removeEventListener("scroll", scrolled, true);
				window.removeEventListener("resize", schedule);
			};
		}
		//#endregion
		//#region lib/client/model-labels.js
		/** Names compare without case, spacing or punctuation, so "DeepSeek-V4.1-Flash" and "DeepSeek V4.1 Flash" clash. */
		const nameKey = (name) => name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || name;
		function groupBy(rows, key) {
			const groups = /* @__PURE__ */ new Map();
			for (const row of rows) {
				const group = groups.get(key(row));
				if (group === void 0) groups.set(key(row), [row]);
				else group.push(row);
			}
			return groups;
		}
		/**
		* Labels for one catalog. A name that repeats inside one provider shows its
		* route wherever the row appears; the whole catalog decides this, so a row
		* keeps its shape while a search narrows the list. Call the result with the
		* rows of one list and whether that list mixes providers (favorites, recents):
		* there a name the list holds from more than one provider also shows its
		* provider. Rows under a provider heading never need it.
		*/
		function rowLabels(choices) {
			const twins = groupBy(choices, (row) => JSON.stringify([row.provider, nameKey(row.name)]));
			const route = (row) => {
				const same = twins.get(JSON.stringify([row.provider, nameKey(row.name)])) ?? [];
				if (same.length < 2) return void 0;
				return row.description && same.filter((twin) => twin.description === row.description).length === 1 ? row.description : row.model;
			};
			return (rows, mixed) => {
				const named = mixed ? groupBy(rows, (row) => nameKey(row.name)) : /* @__PURE__ */ new Map();
				return (row) => {
					const others = (named.get(nameKey(row.name)) ?? []).filter((other) => other.provider !== row.provider);
					const provider = others.length === 0 ? void 0 : others.some((other) => nameKey(other.providerName) === nameKey(row.providerName)) ? `${row.providerName} (${row.provider})` : row.providerName;
					const path = route(row);
					const detail = [provider, path].filter(Boolean).join(" · ");
					return {
						...detail === "" ? {} : { detail },
						spoken: [
							row.name,
							provider ?? row.providerName,
							path
						].filter(Boolean).join(" · "),
						title: [
							`${row.name} · ${row.providerName}`,
							`${row.provider}/${row.model}`,
							row.description
						].filter(Boolean).join("\n")
					};
				};
			};
		}
		//#endregion
		//#region \0dsh-css:src/client/ModelPicker.module.css.mjs
		var ModelPicker_module_css_default = {
			"apply": "ByUlLW_apply",
			"applyModel": "ByUlLW_applyModel",
			"cancel": "ByUlLW_cancel",
			"check": "ByUlLW_check",
			"chevron": "ByUlLW_chevron",
			"chipStar": "ByUlLW_chipStar",
			"chipWrap": "ByUlLW_chipWrap",
			"clear": "ByUlLW_clear",
			"compact": "ByUlLW_compact",
			"confirmActions": "ByUlLW_confirmActions",
			"description": "ByUlLW_description",
			"draftCopy": "ByUlLW_draftCopy",
			"draftSummary": "ByUlLW_draftSummary",
			"effort": "ByUlLW_effort",
			"effortSection": "ByUlLW_effortSection",
			"effortUnavailable": "ByUlLW_effortUnavailable",
			"efforts": "ByUlLW_efforts",
			"empty": "ByUlLW_empty",
			"error": "ByUlLW_error",
			"favoriteToggle": "ByUlLW_favoriteToggle",
			"group": "ByUlLW_group",
			"groupTitle": "ByUlLW_groupTitle",
			"groups": "ByUlLW_groups",
			"menu": "ByUlLW_menu",
			"menuHeader": "ByUlLW_menuHeader",
			"menuWithNativeOptions": "ByUlLW_menuWithNativeOptions",
			"modelName": "ByUlLW_modelName",
			"modelRow": "ByUlLW_modelRow",
			"muted": "ByUlLW_muted",
			"nativeOptions": "ByUlLW_nativeOptions",
			"notice": "ByUlLW_notice",
			"option": "ByUlLW_option",
			"optionCopy": "ByUlLW_optionCopy",
			"optionError": "ByUlLW_optionError",
			"pane": "ByUlLW_pane",
			"paneBack": "ByUlLW_paneBack",
			"paneBody": "ByUlLW_paneBody",
			"paneHeader": "ByUlLW_paneHeader",
			"paneTitle": "ByUlLW_paneTitle",
			"retry": "ByUlLW_retry",
			"role": "ByUlLW_role",
			"root": "ByUlLW_root",
			"rowChip": "ByUlLW_rowChip",
			"rowChips": "ByUlLW_rowChips",
			"rowStar": "ByUlLW_rowStar",
			"scopeHint": "ByUlLW_scopeHint",
			"search": "ByUlLW_search",
			"selected": "ByUlLW_selected",
			"selectionEditor": "ByUlLW_selectionEditor",
			"source": "ByUlLW_source",
			"star": "ByUlLW_star",
			"status": "ByUlLW_status",
			"stretch": "ByUlLW_stretch",
			"teamHint": "ByUlLW_teamHint",
			"teamLabel": "ByUlLW_teamLabel",
			"teamRow": "ByUlLW_teamRow",
			"teamToggle": "ByUlLW_teamToggle",
			"trigger": "ByUlLW_trigger",
			"triggerEffort": "ByUlLW_triggerEffort",
			"triggerLabel": "ByUlLW_triggerLabel",
			"visuallyHidden": "ByUlLW_visuallyHidden",
			"warning": "ByUlLW_warning"
		};
		//#endregion
		//#region lib/client/ModelPicker.js
		/** One searchable, keyboard-accessible model menu shared by every surface. */
		const MenuPortalContext = (0, react.createContext)(void 0);
		/**
		* Optional seam `useDocumentPortal`, a standard prop of slot components: the
		* pickers under a slot component mount their menus through it. Without it the
		* menus mount straight into the document body.
		*/
		function MenuPortalScope({ standard, children }) {
			const provide = standard.useDocumentPortal;
			const portal = typeof provide === "function" ? provide() : void 0;
			return (0, react_jsx_runtime.jsx)(MenuPortalContext.Provider, {
				value: portal,
				children
			});
		}
		/** Mounts a floating layer through the enclosing scope's document portal, or straight into the body. */
		function useMenuMount() {
			const portal = (0, react.useContext)(MenuPortalContext);
			return (layer) => {
				if (portal === void 0) return (0, react_dom.createPortal)(layer, document.body);
				return (0, react_jsx_runtime.jsx)(portal, { children: layer });
			};
		}
		const withEffort = (provider, model, effort) => ({
			provider,
			model,
			...effort === void 0 ? {} : { reasoningEffort: effort }
		});
		/** Star lighting: a short critically damped settle, skipped under reduced motion. */
		function settle(element) {
			if (element === null || typeof element.animate !== "function") return;
			if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
			element.animate([{ transform: "scale(0.85)" }, { transform: "scale(1)" }], {
				duration: 250,
				easing: "cubic-bezier(0.2, 0, 0, 1)"
			});
		}
		function ModelPicker({ sessionId, access, value, onChange, t, disabled, className, placement = "bottom", fallbackLabel, requireSession = false, roleLabel, controlLabel, triggerHint, stretch = false, scopeHint, sourceLabel, onClear, clearLabel, compact = false, renderOptions, renderPane }) {
			const mount = useMenuMount();
			const [catalog, setCatalog] = (0, react.useState)(null);
			const [loading, setLoading] = (0, react.useState)(false);
			const [saving, setSaving] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const [open, setOpen] = (0, react.useState)(false);
			const [query, setQuery] = (0, react.useState)("");
			const [draft, setDraft] = (0, react.useState)();
			const [inherit, setInherit] = (0, react.useState)(false);
			const [notice, setNotice] = (0, react.useState)(null);
			const [optionError, setOptionError] = (0, react.useState)(null);
			const [optionsLayout, setOptionsLayout] = (0, react.useState)();
			const reportPresence = (0, react.useCallback)((present, layout = "menu") => {
				setOptionsLayout(present ? layout : void 0);
			}, []);
			const hasOptions = renderOptions !== void 0 && optionsLayout !== void 0;
			const hasInlineSwitch = hasOptions && optionsLayout === "inline";
			const interrupted = (0, react.useRef)(null);
			const [announcement, setAnnouncement] = (0, react.useState)("");
			const [pane, setPane] = (0, react.useState)(null);
			const paneOpener = (0, react.useRef)(null);
			const paneRef = (0, react.useRef)(null);
			const [ghosts, setGhosts] = (0, react.useState)([]);
			const savingRef = (0, react.useRef)(false);
			const [position, setPosition] = (0, react.useState)({
				left: 0,
				top: 0,
				height: 480
			});
			const triggerRef = (0, react.useRef)(null);
			const menuRef = (0, react.useRef)(null);
			const searchRef = (0, react.useRef)(null);
			const starRef = (0, react.useRef)(null);
			const loadRevision = (0, react.useRef)(0);
			const preferences = (0, react.useSyncExternalStore)(modelPreferences.subscribe, modelPreferences.getSnapshot);
			const shown = (0, react.useMemo)(() => {
				const kept = ghosts.filter((item) => !hasFavorite(preferences, item.provider, item.model, item.effort));
				return kept.length === 0 ? preferences : {
					...preferences,
					favorites: [...preferences.favorites, ...kept]
				};
			}, [preferences, ghosts]);
			const id = (0, react.useId)();
			const blocked = disabled || saving;
			const load = () => {
				const revision = ++loadRevision.current;
				setLoading(true);
				setError(null);
				access.loadCatalog().then((next) => {
					if (revision === loadRevision.current) {
						setCatalog(next);
						setLoading(false);
					}
				}).catch((cause) => {
					if (revision === loadRevision.current) {
						setError(cause instanceof Error ? cause.message : String(cause));
						setLoading(false);
					}
				});
			};
			(0, react.useEffect)(() => {
				load();
				return () => {
					loadRevision.current += 1;
				};
			}, [access]);
			const choices = (0, react.useMemo)(() => catalog?.groups.flatMap((group) => group.models.map((model) => ({
				...model,
				provider: group.id,
				providerName: group.name,
				model: model.id
			}))) ?? [], [catalog]);
			const labels = (0, react.useMemo)(() => rowLabels(choices), [choices]);
			const selected = choices.find((row) => row.provider === value?.provider && row.model === value.model);
			const reasoning = selected?.reasoning;
			const effectiveEffort = value?.reasoningEffort ?? reasoning?.defaultEffort;
			const effortLabel = reasoning?.efforts.find((row) => row.id === effectiveEffort)?.name ?? (effectiveEffort || void 0);
			const modelLabel = selected?.name ?? value?.model ?? fallbackLabel ?? t("triggerFallback");
			const fullLabel = [
				controlLabel ?? roleLabel,
				modelLabel,
				effortLabel
			].filter(Boolean).join(" · ");
			const draftModel = choices.find((row) => row.provider === draft?.provider && row.model === draft.model);
			const draftReasoning = draftModel?.reasoning;
			const draftEffortName = draft !== void 0 && draftReasoning !== void 0 && draftReasoning.efforts.length > 0 ? draftReasoning.efforts.find((level) => level.id === draft.reasoningEffort)?.name ?? draft.reasoningEffort ?? t("effortDefault") : void 0;
			const draftTitle = [draftModel?.name ?? draft?.model, draftEffortName].filter(Boolean).join(" · ");
			const draftFavorite = draft !== void 0 && isFavorite(preferences, draft);
			const favoritesFull = !draftFavorite && preferences.favorites.length >= 40;
			const unchanged = !inherit && sameSelection(draft, value);
			const close = (focus = false) => {
				if (savingRef.current) return;
				setOpen(false);
				setPane(null);
				if (focus) triggerRef.current?.focus();
			};
			const dismissForConfirmation = () => {
				if (sessionId && draft && !unchanged) interrupted.current = {
					sessionId,
					value,
					draft
				};
				close(true);
			};
			const toggleMenu = () => {
				if (open) {
					close();
					return;
				}
				const previous = interrupted.current;
				interrupted.current = null;
				const next = previous && previous.sessionId === sessionId && sameSelection(previous.value, value) ? previous.draft : value;
				setDraft(next === void 0 ? void 0 : { ...next });
				setQuery("");
				setInherit(false);
				setError(null);
				setNotice(null);
				setOptionError(null);
				setAnnouncement("");
				setGhosts([]);
				setPane(null);
				setOpen(true);
				load();
			};
			const leavePane = () => {
				paneOpener.current = pane?.key ?? null;
				setPane(null);
			};
			(0, react.useLayoutEffect)(() => {
				if (pane !== null) {
					if (!paneRef.current?.contains(document.activeElement)) paneRef.current?.focus();
					return;
				}
				const key = paneOpener.current;
				paneOpener.current = null;
				if (key !== null) menuRef.current?.querySelector(`[data-model-menu-pane=${JSON.stringify(key)}]`)?.focus();
			}, [pane]);
			(0, react.useLayoutEffect)(() => {
				if (!open) return;
				let starting = true;
				const stop = followTrigger({
					trigger: () => triggerRef.current,
					menu: () => menuRef.current,
					placement,
					place: ({ upwards, ...next }) => {
						if (starting) setPosition(next);
						else (0, react_dom.flushSync)(() => {
							setPosition(next);
						});
						if (menuRef.current) menuRef.current.dataset.upwards = String(upwards);
					},
					close
				});
				starting = false;
				searchRef.current?.focus();
				const outside = (event) => {
					if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target)) close();
				};
				document.addEventListener("pointerdown", outside);
				return () => {
					stop();
					document.removeEventListener("pointerdown", outside);
				};
			}, [open, placement]);
			(0, react.useEffect)(() => {
				if (disabled && !saving) close();
			}, [disabled, saving]);
			const commit = (action, next) => {
				if (blocked || savingRef.current) return;
				savingRef.current = true;
				setSaving(true);
				setError(null);
				Promise.resolve().then(action).then(() => {
					if (next) modelPreferences.remember(next);
					savingRef.current = false;
					setSaving(false);
					close(true);
				}).catch((cause) => {
					savingRef.current = false;
					setSaving(false);
					setError(cause instanceof Error ? cause.message : String(cause));
				});
			};
			/** A model name: keep the effort already chosen for it here, else its last applied effort, else the default. */
			const pick = (row) => {
				if (blocked) return;
				const current = inherit ? value : draft;
				const next = current?.provider === row.provider && current.model === row.model ? { ...current } : value?.provider === row.provider && value.model === row.model ? { ...value } : withEffort(row.provider, row.model, startingEffort(preferences, row));
				setDraft(next);
				setInherit(false);
				setNotice(null);
			};
			/** An effort chip: exactly that combination, or the default when the saved effort is gone. */
			const pickChip = (row, chip) => {
				if (blocked) return;
				if (chip.stale) {
					setDraft(withEffort(row.provider, row.model, row.reasoning?.defaultEffort));
					setNotice(t("staleEffort").replace("{effort}", chip.name));
				} else {
					setDraft(withEffort(row.provider, row.model, chip.effort ?? void 0));
					setNotice(null);
				}
				setInherit(false);
			};
			/** One star toggle for the editor, chip badges, and model-only rows; a removal leaves a restorable placeholder. */
			const toggleChoice = (provider, model, effort, title, star) => {
				const adding = !hasFavorite(preferences, provider, model, effort);
				if (!modelPreferences.toggleFavorite(withEffort(provider, model, effort ?? void 0))) return;
				const same = (item) => item.provider === provider && item.model === model && item.effort === effort;
				setGhosts((current) => adding ? current.filter((item) => !same(item)) : [...current.filter((item) => !same(item)), {
					provider,
					model,
					effort
				}]);
				setAnnouncement(t(adding ? "favoriteAdded" : "favoriteRemoved").replace("{name}", title));
				if (adding) settle(star);
			};
			const toggleFavorite = () => {
				if (draft === void 0 || draftModel === void 0) return;
				toggleChoice(draft.provider, draft.model, effortOf(draft), draftTitle, starRef.current);
			};
			const apply = () => {
				if (inherit && onClear !== void 0) commit(onClear);
				else if (!unchanged && draft !== void 0 && draftModel !== void 0) commit(() => onChange(draft), draft);
			};
			const onKeyDown = (event) => {
				if (event.key === "Escape") {
					event.preventDefault();
					if (pane) leavePane();
					else close(true);
					return;
				}
				if (event.key === "Tab") {
					const items = Array.from(menuRef.current?.querySelectorAll("input, button:not(:disabled), [role=\"switch\"][tabindex=\"0\"]") ?? []);
					const at = items.indexOf(document.activeElement);
					if (!event.shiftKey && at === items.length - 1 || event.shiftKey && at === 0) {
						event.preventDefault();
						items[event.shiftKey ? items.length - 1 : 0]?.focus();
					}
					return;
				}
				const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
				const row = active?.closest("[data-model-row]");
				if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
					if (!row) return;
					const items = Array.from(row.querySelectorAll("[data-model-option]:not(:disabled), [data-effort-chip]:not(:disabled)"));
					const at = items.indexOf(active);
					if (at < 0) return;
					event.preventDefault();
					items[event.key === "ArrowRight" ? Math.min(at + 1, items.length - 1) : Math.max(at - 1, 0)]?.focus();
					return;
				}
				if (active?.closest("[role=\"switch\"]") && pane) return;
				if (![
					"ArrowDown",
					"ArrowUp",
					"Home",
					"End"
				].includes(event.key)) return;
				if (event.target === searchRef.current && ["Home", "End"].includes(event.key)) return;
				event.preventDefault();
				const items = Array.from(menuRef.current?.querySelectorAll("[data-model-option]:not(:disabled), [role=\"menu\"] [role^=\"menuitem\"]:not(:disabled), [data-model-options] [role=\"switch\"]:not(:disabled)") ?? []);
				const at = items.indexOf(row?.querySelector("[data-model-option]") ?? active);
				items[event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1]?.focus();
			};
			const normalized = query.trim().toLocaleLowerCase();
			const words = normalized.split(/\s+/).filter(Boolean);
			const visible = choices.filter((row) => {
				const text = [
					row.name,
					row.model,
					row.description ?? "",
					row.providerName,
					row.provider
				].join("\n").toLocaleLowerCase();
				return words.every((word) => text.includes(word));
			});
			const plain = (rows) => rows.map((choice) => ({
				choice,
				chips: []
			}));
			const byProvider = (rows) => catalog?.groups.map((group) => ({
				id: `provider:${group.id}`,
				label: group.name,
				shortcut: false,
				rows: plain(rows.filter((row) => row.provider === group.id))
			})) ?? [];
			const sections = (normalized ? byProvider(visible) : [
				{
					id: "favorites",
					label: t("favorites"),
					shortcut: true,
					rows: favoriteRows(shown, choices, t("effortDefaultShort"))
				},
				{
					id: "recent",
					label: t("recentModels"),
					shortcut: true,
					rows: recentRows(shown, choices, t("effortDefaultShort"))
				},
				...byProvider(choices)
			]).map((section) => ({
				...section,
				labelOf: labels(section.rows.map((item) => item.choice), section.shortcut)
			}));
			const draftEffort = draft === void 0 ? void 0 : effortOf(draft);
			if (requireSession && sessionId === void 0) return (0, react_jsx_runtime.jsx)("p", {
				className: ModelPicker_module_css_default.muted,
				children: t("noSession")
			});
			return (0, react_jsx_runtime.jsxs)("div", {
				className: [
					ModelPicker_module_css_default.root,
					compact ? ModelPicker_module_css_default.compact : void 0,
					stretch ? ModelPicker_module_css_default.stretch : void 0,
					className
				].filter(Boolean).join(" "),
				children: [(0, react_jsx_runtime.jsxs)("button", {
					ref: triggerRef,
					type: "button",
					className: ModelPicker_module_css_default.trigger,
					"aria-label": fullLabel,
					"aria-haspopup": "dialog",
					"aria-expanded": open,
					"aria-controls": open ? id : void 0,
					title: triggerHint ? `${fullLabel}\n${triggerHint}` : fullLabel,
					disabled: blocked,
					onClick: toggleMenu,
					children: [
						roleLabel && (0, react_jsx_runtime.jsx)("span", {
							className: ModelPicker_module_css_default.role,
							children: roleLabel
						}),
						(0, react_jsx_runtime.jsx)("span", {
							className: ModelPicker_module_css_default.triggerLabel,
							children: modelLabel
						}),
						effortLabel && (0, react_jsx_runtime.jsx)("span", {
							className: ModelPicker_module_css_default.triggerEffort,
							children: effortLabel
						}),
						(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronDownOutlineMedium, { className: ModelPicker_module_css_default.chevron })
					]
				}), open && mount((0, react_jsx_runtime.jsxs)("div", {
					ref: menuRef,
					id,
					role: "dialog",
					"aria-modal": "true",
					"aria-label": controlLabel ?? roleLabel ?? t("menuAria"),
					className: hasOptions ? `${ModelPicker_module_css_default.menu} ${ModelPicker_module_css_default.menuWithNativeOptions}` : ModelPicker_module_css_default.menu,
					style: {
						left: position.left,
						top: position.top,
						maxHeight: position.height
					},
					onKeyDown,
					children: [
						!pane && (0, react_jsx_runtime.jsxs)("header", {
							className: ModelPicker_module_css_default.menuHeader,
							children: [(0, react_jsx_runtime.jsx)("span", { children: controlLabel ?? roleLabel ?? t("menuAria") }), sourceLabel && (0, react_jsx_runtime.jsx)("span", {
								className: ModelPicker_module_css_default.source,
								children: sourceLabel
							})]
						}),
						pane ? (0, react_jsx_runtime.jsxs)("section", {
							ref: paneRef,
							className: ModelPicker_module_css_default.pane,
							"aria-label": pane.title,
							tabIndex: -1,
							onBlur: (event) => {
								if (event.relatedTarget !== null) return;
								const surface = event.currentTarget;
								queueMicrotask(() => {
									if (surface.isConnected && document.activeElement === document.body) surface.focus({ preventScroll: true });
								});
							},
							children: [
								(0, react_jsx_runtime.jsxs)("div", {
									className: ModelPicker_module_css_default.paneHeader,
									children: [(0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: ModelPicker_module_css_default.paneBack,
										"aria-label": t("paneBack"),
										title: t("paneBack"),
										onClick: leavePane,
										children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconChevronLeftOutlineMedium, {})
									}), (0, react_jsx_runtime.jsx)("span", {
										className: ModelPicker_module_css_default.paneTitle,
										children: pane.title
									})]
								}),
								(0, react_jsx_runtime.jsx)("div", {
									className: ModelPicker_module_css_default.paneBody,
									children: renderPane?.(pane.key, {
										locked: blocked,
										dismiss: () => {
											close(true);
										},
										reportFailure: setOptionError
									})
								}),
								optionError && (0, react_jsx_runtime.jsx)("p", {
									className: ModelPicker_module_css_default.optionError,
									role: "alert",
									children: optionError
								})
							]
						}) : (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
							(0, react_jsx_runtime.jsx)("input", {
								ref: searchRef,
								className: ModelPicker_module_css_default.search,
								value: query,
								onChange: (event) => {
									setQuery(event.target.value);
								},
								placeholder: t("searchPlaceholder"),
								"aria-label": t("searchPlaceholder")
							}),
							error && (0, react_jsx_runtime.jsxs)("div", {
								className: ModelPicker_module_css_default.error,
								role: "alert",
								children: [(0, react_jsx_runtime.jsx)("span", { children: error }), (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: ModelPicker_module_css_default.retry,
									onClick: load,
									children: t("retry")
								})]
							}),
							catalog && value && !selected && !loading && (0, react_jsx_runtime.jsxs)("div", {
								className: ModelPicker_module_css_default.warning,
								role: "alert",
								children: [
									t("routeMissing"),
									" (",
									value.provider,
									"/",
									value.model,
									")"
								]
							}),
							catalog?.failures.length ? (0, react_jsx_runtime.jsxs)("div", {
								className: ModelPicker_module_css_default.warning,
								children: [
									t("catalogPartial"),
									": ",
									catalog.failures.map((row) => row.name).join(", ")
								]
							}) : null,
							(0, react_jsx_runtime.jsxs)("div", {
								className: ModelPicker_module_css_default.groups,
								"aria-busy": loading || saving,
								children: [
									loading && !catalog && (0, react_jsx_runtime.jsx)("div", {
										className: ModelPicker_module_css_default.status,
										children: t("statusLoading")
									}),
									sections.filter((section) => section.rows.length).map((section) => (0, react_jsx_runtime.jsxs)("section", {
										className: ModelPicker_module_css_default.group,
										"aria-label": section.label,
										children: [(0, react_jsx_runtime.jsx)("h4", {
											className: ModelPicker_module_css_default.groupTitle,
											children: section.label
										}), section.rows.map(({ choice: row, chips, modelFavorite }) => {
											const current = !inherit && row.provider === draft?.provider && row.model === draft.model;
											const favorites = section.id === "favorites";
											/** The badge star for one saved combination: filled while saved, hollow once removed in this menu. */
											const star = (effort, title, className) => {
												const saved = hasFavorite(preferences, row.provider, row.model, effort);
												const label = t(saved ? "unfavoriteChoice" : "favoriteChoice").replace("{name}", title);
												const full = !saved && preferences.favorites.length >= 40;
												return (0, react_jsx_runtime.jsx)("button", {
													type: "button",
													tabIndex: -1,
													"data-favorite-star": true,
													className,
													"aria-pressed": saved,
													"aria-label": label,
													title: full ? t("favoritesFull") : label,
													disabled: full,
													onClick: (event) => {
														toggleChoice(row.provider, row.model, effort, title, event.currentTarget.firstElementChild);
													},
													children: (0, react_jsx_runtime.jsx)("span", {
														className: ModelPicker_module_css_default.star,
														"aria-hidden": "true",
														children: saved ? "★" : "☆"
													})
												});
											};
											const removeKey = (effort, title) => (event) => {
												if (!favorites || event.key !== "Delete" && event.key !== "Backspace") return;
												event.preventDefault();
												toggleChoice(row.provider, row.model, effort, title, null);
											};
											const modelGhost = modelFavorite === true && !hasFavorite(preferences, row.provider, row.model, null);
											const rowLabel = section.labelOf(row);
											return (0, react_jsx_runtime.jsxs)("div", {
												className: ModelPicker_module_css_default.modelRow,
												"data-model-row": true,
												"data-ghost": favorites && modelGhost ? "true" : void 0,
												children: [
													(0, react_jsx_runtime.jsxs)("button", {
														type: "button",
														"data-model-option": true,
														className: [ModelPicker_module_css_default.option, current ? ModelPicker_module_css_default.selected : ""].filter(Boolean).join(" "),
														"aria-pressed": current,
														"aria-label": rowLabel.spoken,
														disabled: blocked,
														title: rowLabel.title,
														onClick: () => {
															pick(row);
														},
														onKeyDown: favorites && modelFavorite ? removeKey(null, rowLabel.spoken) : void 0,
														children: [(0, react_jsx_runtime.jsxs)("span", {
															className: ModelPicker_module_css_default.optionCopy,
															children: [(0, react_jsx_runtime.jsx)("span", {
																className: ModelPicker_module_css_default.modelName,
																children: row.name
															}), rowLabel.detail && (0, react_jsx_runtime.jsx)("span", {
																className: ModelPicker_module_css_default.description,
																children: rowLabel.detail
															})]
														}), current && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineMedium, { className: ModelPicker_module_css_default.check })]
													}),
													favorites && modelFavorite && star(null, rowLabel.spoken, ModelPicker_module_css_default.rowStar),
													chips.length > 0 && (0, react_jsx_runtime.jsx)("div", {
														className: ModelPicker_module_css_default.rowChips,
														children: chips.map((chip) => {
															const label = `${rowLabel.spoken} · ${chip.name}`;
															const ghost = favorites && !hasFavorite(preferences, row.provider, row.model, chip.effort);
															return (0, react_jsx_runtime.jsxs)("span", {
																className: ModelPicker_module_css_default.chipWrap,
																"data-ghost": ghost ? "true" : void 0,
																children: [(0, react_jsx_runtime.jsx)("button", {
																	type: "button",
																	"data-effort-chip": true,
																	"data-stale": chip.stale ? "true" : void 0,
																	className: [ModelPicker_module_css_default.effort, ModelPicker_module_css_default.rowChip].join(" "),
																	"aria-pressed": current && !chip.stale && draftEffort === chip.effort,
																	"aria-label": chip.stale ? `${label} · ${t("staleEffortChip")}` : label,
																	"aria-keyshortcuts": favorites ? "Delete" : void 0,
																	title: chip.stale ? t("staleEffortChip") : label,
																	disabled: blocked,
																	onClick: () => {
																		pickChip(row, chip);
																	},
																	onKeyDown: removeKey(chip.effort, label),
																	children: chip.name
																}), favorites && star(chip.effort, label, ModelPicker_module_css_default.chipStar)]
															}, chip.effort ?? "\0default");
														})
													})
												]
											}, modelKey(row));
										})]
									}, section.id)),
									!loading && visible.length === 0 && (0, react_jsx_runtime.jsx)("div", {
										className: ModelPicker_module_css_default.empty,
										children: t(normalized ? "noResults" : "emptyModels")
									})
								]
							}),
							renderOptions && (0, react_jsx_runtime.jsx)("div", {
								"data-model-options": true,
								className: hasOptions ? ModelPicker_module_css_default.nativeOptions : void 0,
								role: hasOptions ? hasInlineSwitch ? "group" : "menu" : void 0,
								"aria-label": hasOptions ? t("modelOptionsLabel") : void 0,
								children: renderOptions({
									locked: blocked,
									dismiss: () => {
										close(true);
									},
									dismissForConfirmation,
									reportFailure: setOptionError,
									reportPresence,
									openPane: (next) => {
										setOptionError(null);
										setPane(next);
									}
								})
							}),
							renderOptions && hasOptions && optionError && (0, react_jsx_runtime.jsx)("p", {
								className: ModelPicker_module_css_default.optionError,
								role: "alert",
								children: optionError
							}),
							onClear && (0, react_jsx_runtime.jsxs)("button", {
								className: ModelPicker_module_css_default.clear,
								type: "button",
								"aria-pressed": inherit,
								disabled: blocked,
								onClick: () => {
									setInherit(true);
									setNotice(null);
								},
								children: [clearLabel ?? t("modeFollow"), inherit && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconCheckOutlineMedium, { className: ModelPicker_module_css_default.check })]
							}),
							(0, react_jsx_runtime.jsxs)("div", {
								className: ModelPicker_module_css_default.selectionEditor,
								children: [
									(0, react_jsx_runtime.jsxs)("div", {
										className: ModelPicker_module_css_default.draftSummary,
										children: [(0, react_jsx_runtime.jsxs)("div", {
											className: ModelPicker_module_css_default.draftCopy,
											children: [(0, react_jsx_runtime.jsx)("span", {
												className: ModelPicker_module_css_default.modelName,
												children: inherit ? clearLabel ?? t("modeFollow") : draft === void 0 ? t("triggerFallback") : draftTitle
											}), !inherit && draftModel && (0, react_jsx_runtime.jsx)("span", {
												className: ModelPicker_module_css_default.description,
												children: `${draftModel.providerName} · ${draftModel.model}`
											})]
										}), !inherit && draft && draftModel && (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: ModelPicker_module_css_default.favoriteToggle,
											"aria-pressed": draftFavorite,
											"aria-label": t(draftFavorite ? "unfavoriteChoice" : "favoriteChoice").replace("{name}", draftTitle),
											title: favoritesFull ? t("favoritesFull") : t(draftFavorite ? "unfavoriteChoice" : "favoriteChoice").replace("{name}", draftTitle),
											disabled: favoritesFull,
											onClick: toggleFavorite,
											children: (0, react_jsx_runtime.jsx)("span", {
												ref: starRef,
												className: ModelPicker_module_css_default.star,
												"aria-hidden": "true",
												children: draftFavorite ? "★" : "☆"
											})
										})]
									}),
									notice && !inherit && (0, react_jsx_runtime.jsx)("p", {
										className: ModelPicker_module_css_default.notice,
										role: "status",
										children: notice
									}),
									!inherit && draftModel && (draftReasoning && draftReasoning.efforts.length > 0 ? (0, react_jsx_runtime.jsxs)("section", {
										className: ModelPicker_module_css_default.effortSection,
										"aria-label": t("effortLabel"),
										children: [(0, react_jsx_runtime.jsx)("span", {
											className: ModelPicker_module_css_default.groupTitle,
											children: t("effortLabel")
										}), (0, react_jsx_runtime.jsx)("div", {
											className: ModelPicker_module_css_default.efforts,
											children: [{
												id: void 0,
												name: t("effortDefault"),
												description: void 0
											}, ...draftReasoning.efforts].map((level) => (0, react_jsx_runtime.jsx)("button", {
												type: "button",
												className: ModelPicker_module_css_default.effort,
												"aria-pressed": draft?.reasoningEffort === level.id,
												disabled: blocked,
												title: level.description,
												onClick: () => {
													if (draft === void 0) return;
													setDraft(withEffort(draft.provider, draft.model, level.id));
													setNotice(null);
												},
												children: level.name
											}, level.id ?? "default"))
										})]
									}) : (0, react_jsx_runtime.jsx)("p", {
										className: ModelPicker_module_css_default.effortUnavailable,
										children: t("emptyEfforts")
									})),
									(0, react_jsx_runtime.jsx)("div", {
										className: ModelPicker_module_css_default.confirmActions,
										children: hasInlineSwitch && unchanged && !saving ? (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: ModelPicker_module_css_default.cancel,
											onClick: () => {
												close(true);
											},
											children: t("done")
										}) : (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: ModelPicker_module_css_default.cancel,
											disabled: saving,
											onClick: () => {
												close(true);
											},
											children: t("cancel")
										}), (0, react_jsx_runtime.jsx)("button", {
											type: "button",
											className: hasInlineSwitch ? `${ModelPicker_module_css_default.apply} ${ModelPicker_module_css_default.applyModel}` : ModelPicker_module_css_default.apply,
											disabled: blocked || unchanged || !(inherit ? onClear !== void 0 : draftModel !== void 0),
											onClick: apply,
											children: saving ? t("statusSaving") : t(hasInlineSwitch ? "applyModel" : "applySelection")
										})] })
									})
								]
							})
						] }),
						(0, react_jsx_runtime.jsx)("span", {
							className: ModelPicker_module_css_default.visuallyHidden,
							role: "status",
							"aria-live": "polite",
							children: announcement
						}),
						scopeHint && !pane && (0, react_jsx_runtime.jsx)("footer", {
							className: ModelPicker_module_css_default.scopeHint,
							children: scopeHint
						})
					]
				}))]
			});
		}
		//#endregion
		//#region lib/client/SeamNotice.js
		/** [missing seams: off or paused, unexpected data only: conservative fallback] */
		const IMPACT = {
			"model-lock": ["seamLockPaused", "seamLockStrict"],
			"plan-switch": ["seamPlanOff", "seamPlanLate"],
			"chat-controls": ["seamChatOff", "seamChatOff"],
			"child-model": ["seamChildModelOff", "seamChildModelOff"],
			"native-options": ["seamNativeOptionsOff", "seamNativeOptionsOff"]
		};
		/** Whether the model lock is paused, so a raw host error would repeat this notice. */
		function lockPaused(reports) {
			return reports?.some((report) => report.capability === "model-lock" && report.missing.length > 0) ?? false;
		}
		function Seams({ label, seams }) {
			if (!seams.length) return null;
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				(0, react_jsx_runtime.jsx)("br", {}),
				label,
				seams.map((seam, index) => (0, react_jsx_runtime.jsxs)("span", { children: [index > 0 ? ", " : "", (0, react_jsx_runtime.jsx)("code", { children: seam })] }, seam))
			] });
		}
		function SeamNotice({ reports, t, className }) {
			if (!reports.length) return null;
			return (0, react_jsx_runtime.jsxs)("div", {
				className,
				role: "alert",
				"data-model-switch-seams": "",
				children: [reports.map((report) => (0, react_jsx_runtime.jsxs)("p", { children: [
					t(IMPACT[report.capability][report.missing.length ? 0 : 1]),
					(0, react_jsx_runtime.jsx)(Seams, {
						label: t("seamMissing"),
						seams: report.missing
					}),
					(0, react_jsx_runtime.jsx)(Seams, {
						label: t("seamMismatched"),
						seams: report.mismatched
					})
				] }, report.capability)), (0, react_jsx_runtime.jsx)("p", { children: t("seamHint") })]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/styles.module.css.mjs
		var styles_module_css_default = {
			"actions": "_0K34_a_actions",
			"body": "_0K34_a_body",
			"card": "_0K34_a_card",
			"dot": "_0K34_a_dot",
			"error": "_0K34_a_error",
			"feedback": "_0K34_a_feedback",
			"footer": "_0K34_a_footer",
			"frame": "_0K34_a_frame",
			"planPicker": "_0K34_a_planPicker",
			"saveStatus": "_0K34_a_saveStatus",
			"seamBanner": "_0K34_a_seamBanner",
			"section": "_0K34_a_section",
			"settingControl": "_0K34_a_settingControl",
			"settingCopy": "_0K34_a_settingCopy",
			"settingHint": "_0K34_a_settingHint",
			"settingRow": "_0K34_a_settingRow",
			"settingTitle": "_0K34_a_settingTitle",
			"settingsHeader": "_0K34_a_settingsHeader",
			"settingsList": "_0K34_a_settingsList",
			"strip": "_0K34_a_strip",
			"title": "_0K34_a_title"
		};
		//#endregion
		//#region lib/client/SettingsSection.js
		/** Three settings rows, with only the scope needed to choose a model. */
		function SettingRow({ title, hint, children }) {
			const id = (0, react.useId)();
			return (0, react_jsx_runtime.jsxs)("section", {
				className: styles_module_css_default.settingRow,
				"aria-labelledby": id,
				children: [(0, react_jsx_runtime.jsxs)("div", {
					className: styles_module_css_default.settingCopy,
					children: [(0, react_jsx_runtime.jsx)("h3", {
						id,
						className: styles_module_css_default.settingTitle,
						children: title
					}), (0, react_jsx_runtime.jsx)("p", {
						className: styles_module_css_default.settingHint,
						children: hint
					})]
				}), (0, react_jsx_runtime.jsx)("div", {
					className: styles_module_css_default.settingControl,
					children
				})]
			});
		}
		function RouteRow({ title, hint, route, save, access, t, busy }) {
			return (0, react_jsx_runtime.jsx)(SettingRow, {
				title,
				hint,
				children: (0, react_jsx_runtime.jsx)(ModelPicker, {
					stretch: true,
					sessionId: void 0,
					access,
					value: resolveCustomSelection(route),
					disabled: busy,
					t,
					controlLabel: title,
					fallbackLabel: route.mode === "custom" ? t("triggerFallback") : t("modeFollow"),
					onChange: (selection) => save({
						mode: "custom",
						selection
					}),
					onClear: route.mode === "custom" ? () => save({
						mode: "follow-main",
						selection: route.selection
					}) : void 0,
					clearLabel: t("modeFollow")
				})
			});
		}
		function SettingsSection(props) {
			if (!props.store || !props.mainStore || !props.access || !props.t || !props.seams) return null;
			return (0, react_jsx_runtime.jsx)(MenuPortalScope, {
				standard: props,
				children: (0, react_jsx_runtime.jsx)(SettingsSectionLoaded, {
					store: props.store,
					mainStore: props.mainStore,
					access: props.access,
					t: props.t,
					seams: props.seams
				})
			});
		}
		function useSeamReport(load) {
			const [result, setResult] = (0, react.useState)({});
			(0, react.useEffect)(() => {
				let live = true;
				load().then((check) => {
					if (live) setResult(check);
				}, (cause) => {
					if (live) setResult({ error: cause instanceof Error ? cause.message : String(cause) });
				});
				return () => {
					live = false;
				};
			}, [load]);
			return result;
		}
		function SettingsSectionLoaded({ store, mainStore, access, t, seams }) {
			const seamReport = useSeamReport(seams);
			const snap = (0, react.useSyncExternalStore)((listener) => store.subscribe(listener), () => store.getSnapshot());
			const main = (0, react.useSyncExternalStore)((listener) => mainStore.subscribe(listener), () => mainStore.getSnapshot());
			const [saving, setSaving] = (0, react.useState)(false);
			const [message, setMessage] = (0, react.useState)(null);
			const [error, setError] = (0, react.useState)(null);
			const save = async (write) => {
				setSaving(true);
				setMessage(null);
				setError(null);
				try {
					await write();
					setMessage(t("saved"));
				} catch (cause) {
					setError(cause instanceof Error ? cause.message : String(cause));
					throw cause;
				} finally {
					setSaving(false);
				}
			};
			const saveRoute = (field) => (next) => save(() => store.saveRoute(field, next));
			const busy = saving || snap.status !== "ready";
			return (0, react_jsx_runtime.jsxs)("div", {
				className: styles_module_css_default.section,
				"data-model-switch-settings": "",
				children: [
					(0, react_jsx_runtime.jsxs)("header", {
						className: styles_module_css_default.settingsHeader,
						children: [(0, react_jsx_runtime.jsx)("h2", {
							className: styles_module_css_default.title,
							children: t("title")
						}), (0, react_jsx_runtime.jsx)("span", {
							className: styles_module_css_default.saveStatus,
							role: "status",
							children: saving ? t("statusSaving") : message
						})]
					}),
					seamReport.reports && (0, react_jsx_runtime.jsx)(SeamNotice, {
						className: styles_module_css_default.seamBanner,
						reports: seamReport.reports,
						t
					}),
					seamReport.error && (0, react_jsx_runtime.jsxs)("p", {
						className: styles_module_css_default.error,
						role: "alert",
						children: [
							t("seamsUnavailable"),
							": ",
							seamReport.error
						]
					}),
					(error || snap.error) && (0, react_jsx_runtime.jsxs)("p", {
						className: styles_module_css_default.error,
						role: "alert",
						children: [
							t("saveError"),
							": ",
							error ?? t("unavailable")
						]
					}),
					(0, react_jsx_runtime.jsxs)("div", {
						className: styles_module_css_default.settingsList,
						children: [
							(0, react_jsx_runtime.jsx)(SettingRow, {
								title: t("mainTitle"),
								hint: t("mainHint"),
								children: main.status === "error" ? (0, react_jsx_runtime.jsx)("p", {
									className: styles_module_css_default.error,
									children: t("mainUnavailable")
								}) : (0, react_jsx_runtime.jsx)(ModelPicker, {
									stretch: true,
									sessionId: void 0,
									access,
									value: main.value,
									disabled: saving || main.status !== "ready",
									t,
									controlLabel: t("mainTitle"),
									fallbackLabel: main.status === "loading" ? t("statusLoading") : void 0,
									onChange: (next) => save(() => mainStore.save(next))
								})
							}),
							(0, react_jsx_runtime.jsx)(RouteRow, {
								title: t("subagentTitle"),
								hint: t("subagentHint"),
								route: snap.value.subagent ?? { mode: "follow-main" },
								save: saveRoute("subagent"),
								access,
								t,
								busy
							}),
							(0, react_jsx_runtime.jsx)(RouteRow, {
								title: t("planPlanningTitle"),
								hint: t("planPlanningHint"),
								route: snap.value.planPlanning ?? { mode: "follow-main" },
								save: saveRoute("planPlanning"),
								access,
								t,
								busy
							})
						]
					})
				]
			});
		}
		//#endregion
		//#region lib/route-contract.js
		const ROUTE_STATUS_PATH = "/_dsh/model-switch/route-status";
		const ROUTE_CONFIRM_PATH = "/_dsh/model-switch/confirm-child-route";
		/** Browser-facing per-session subagent-model override map. */
		const SESSION_OVERRIDES_ROUTE = "/_dsh/model-switch/session-overrides";
		const HOST_SEAMS_PATH = "/_dsh/model-switch/host-seams";
		//#endregion
		//#region lib/client/route-status-store.js
		/** Host acknowledgements, never optimistic lock badges. */
		var RouteStatusStore = class {
			snapshots = /* @__PURE__ */ new Map();
			revisions = /* @__PURE__ */ new Map();
			listeners = /* @__PURE__ */ new Set();
			watched = /* @__PURE__ */ new Map();
			empty = {};
			subscribe = (fn) => {
				this.listeners.add(fn);
				return () => {
					this.listeners.delete(fn);
				};
			};
			get = (id) => this.snapshots.get(id) ?? this.empty;
			watch(id) {
				const current = this.watched.get(id);
				if (current) current.refs++;
				else {
					this.refresh(id).catch(() => {});
					this.watched.set(id, {
						refs: 1,
						timer: setInterval(() => {
							this.refresh(id).catch(() => {});
						}, 4e3)
					});
				}
				return () => {
					const value = this.watched.get(id);
					if (value && --value.refs === 0) {
						clearInterval(value.timer);
						this.watched.delete(id);
					}
				};
			}
			publish(id, value) {
				this.snapshots.set(id, value);
				for (const fn of this.listeners) fn();
			}
			async read(response, id) {
				const body = await response.json().catch(() => ({}));
				const value = body.value;
				if (!response.ok || !body.ok || value?.sessionId !== id || value.policyVersion !== 1) throw new Error(body.error?.message ?? `Routing protection unavailable (HTTP ${response.status})`);
				return value;
			}
			async refresh(id) {
				const revision = (this.revisions.get(id) ?? 0) + 1;
				this.revisions.set(id, revision);
				try {
					const value = await this.read(await fetch(`${ROUTE_STATUS_PATH}?sessionId=${encodeURIComponent(id)}`, {
						credentials: "same-origin",
						cache: "no-store"
					}), id);
					if (this.revisions.get(id) === revision) this.publish(id, { value });
					return value;
				} catch (cause) {
					if (this.revisions.get(id) === revision) this.publish(id, { error: cause instanceof Error ? cause.message : String(cause) });
					throw cause;
				}
			}
			async confirm(parentId, childId, selection) {
				this.revisions.set(childId, (this.revisions.get(childId) ?? 0) + 1);
				const value = await this.read(await fetch(ROUTE_CONFIRM_PATH, {
					method: "POST",
					credentials: "same-origin",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						parentId,
						childId,
						selection
					})
				}), childId);
				this.revisions.set(childId, (this.revisions.get(childId) ?? 0) + 1);
				this.publish(childId, { value });
				if (value.health !== "ready" || value.state !== "locked") throw new Error(value.error ?? "The host did not confirm model protection");
			}
		};
		/** Degraded host capabilities, checked by the host on each read; never polled. */
		async function fetchHostSeams() {
			const response = await fetch(HOST_SEAMS_PATH, {
				credentials: "same-origin",
				cache: "no-store"
			});
			const body = await response.json().catch(() => ({}));
			if (!response.ok || !body.ok || !Array.isArray(body.value)) throw new Error(body.error?.message ?? `HTTP ${response.status}`);
			return body.value;
		}
		//#endregion
		//#region lib/client/session-overrides-store.js
		/**
		* Client mirror of the host per-session subagent-model override map.
		*
		* Reads and writes ride the plugin's loopback HTTP routes; the map is small
		* (one entry per overridden session) so a refresh-on-open + poll store keeps
		* the composer picker honest.
		*/
		const INITIAL = {
			value: {},
			error: null,
			unavailable: false,
			version: 0
		};
		/** Poll-backed store keyed by session id. */
		var SessionOverrideStore = class {
			snap = INITIAL;
			listeners = /* @__PURE__ */ new Set();
			timer;
			refs = 0;
			refreshing;
			writeRevision = 0;
			writing = Promise.resolve();
			subscribe = (listener) => {
				this.listeners.add(listener);
				return () => {
					this.listeners.delete(listener);
				};
			};
			getSnapshot = () => this.snap;
			start(intervalMs = 4e3) {
				this.refs += 1;
				if (this.refs > 1) return;
				this.refresh();
				this.timer = window.setInterval(() => {
					this.refresh();
				}, intervalMs);
			}
			stop() {
				this.refs = Math.max(0, this.refs - 1);
				if (this.refs > 0 || this.timer === void 0) return;
				window.clearInterval(this.timer);
				this.timer = void 0;
			}
			/** Override for one session, from the latest snapshot. */
			get(sessionId) {
				return this.snap.value[sessionId];
			}
			/** Whether the host route is missing (host half predates the client). */
			get unavailable() {
				return this.snap.unavailable;
			}
			/** Write one session's override; `undefined` clears it. */
			async set(sessionId, selection) {
				const operation = this.writing.then(() => this.write(sessionId, selection));
				this.writing = operation.catch(() => {});
				await operation;
			}
			async write(sessionId, selection) {
				this.writeRevision += 1;
				try {
					const response = await fetch(SESSION_OVERRIDES_ROUTE, {
						method: "POST",
						credentials: "same-origin",
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							sessionId,
							selection: selection ?? null
						})
					});
					const body = await response.json().catch(() => void 0);
					if (!response.ok) throw new Error(body?.error?.message ?? `HTTP ${response.status}`);
					if (body?.ok !== true || body.value === void 0) throw new Error("bad session-overrides payload");
					this.snap = {
						value: body.value,
						error: null,
						unavailable: false,
						version: this.snap.version + 1
					};
					this.emit();
				} finally {
					this.writeRevision += 1;
				}
			}
			refresh() {
				return this.refreshing ??= this.fetchSnapshot().finally(() => {
					this.refreshing = void 0;
				});
			}
			async fetchSnapshot() {
				const revision = this.writeRevision;
				try {
					const response = await fetch(SESSION_OVERRIDES_ROUTE, { credentials: "same-origin" });
					if (!response.ok) throw new Error(`HTTP ${response.status}`);
					const body = await response.json().catch(() => ({}));
					if (body.ok !== true || body.value === void 0) throw new Error("bad session-overrides payload");
					if (revision !== this.writeRevision) return;
					this.snap = {
						value: body.value,
						error: null,
						unavailable: false,
						version: this.snap.version + 1
					};
					this.emit();
				} catch (cause) {
					if (revision !== this.writeRevision) return;
					const message = cause instanceof Error ? cause.message : String(cause);
					const missing = message === "HTTP 404" || message === "HTTP 405";
					this.snap = {
						value: this.snap.value,
						error: missing ? null : message,
						unavailable: missing || this.snap.unavailable,
						version: this.snap.version + 1
					};
					this.emit();
				}
			}
			emit() {
				for (const listener of this.listeners) listener();
			}
		};
		//#endregion
		//#region lib/client/SessionModelPicker.js
		/** The session's own model chip: native admission and live projection state, for a root session or a child. */
		function SessionModelPicker({ access, mainStore, t, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }) {
			if (!access || !mainStore || !t) return null;
			return (0, react_jsx_runtime.jsx)(MenuPortalScope, {
				standard,
				children: (0, react_jsx_runtime.jsx)(SessionModelPickerLoaded, {
					...standard,
					access,
					mainStore,
					t,
					child: child === true,
					select,
					missingSeam,
					renderNativeOptions,
					renderNativePane
				})
			});
		}
		function SessionModelPickerLoaded({ access, mainStore, t, locked, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }) {
			const { sessionId, useSessions } = standard;
			const projection = useSessions((state) => state.projectionsBySession[sessionId]?.values.modelSelection ?? state.byId[sessionId]?.projectionValues?.modelSelection);
			const main = (0, react.useSyncExternalStore)((listener) => mainStore.subscribe(listener), () => mainStore.getSnapshot());
			const chosen = projection?.next ?? projection?.lastUsed;
			return (0, react_jsx_runtime.jsx)(ModelPicker, {
				compact: true,
				sessionId,
				access,
				value: chosen ?? (child ? void 0 : main.value),
				onChange: (selection) => select === void 0 ? Promise.reject(new Error(t("childModelUnavailable"))) : select(selection),
				t,
				placement: "top",
				roleLabel: t(child ? "chatChildRole" : "chatMainRole"),
				disabled: locked || select === void 0,
				triggerHint: select === void 0 && missingSeam !== void 0 ? `${t("childModelUnavailable")}\n${t("seamMissing")}${missingSeam}` : void 0,
				scopeHint: t(child ? "childScope" : "mainScope"),
				sourceLabel: child ? void 0 : t(chosen ? "sessionSource" : "defaultSource"),
				seed: false,
				renderOptions: renderNativeOptions === void 0 ? void 0 : (controls) => renderNativeOptions(standard, {
					...controls,
					locked: locked || controls.locked
				}),
				renderPane: renderNativePane === void 0 ? void 0 : (paneKey, controls) => renderNativePane(standard, paneKey, {
					...controls,
					locked: locked || controls.locked
				})
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/SessionSubagentPicker.module.css.mjs
		var SessionSubagentPicker_module_css_default = {
			"error": "QZ6UCa_error",
			"seamFlag": "QZ6UCa_seamFlag",
			"seamPanel": "QZ6UCa_seamPanel",
			"seams": "QZ6UCa_seams",
			"status": "QZ6UCa_status",
			"wrap": "QZ6UCa_wrap"
		};
		//#endregion
		//#region lib/client/SessionSubagentPicker.js
		/** A clearly labelled child route with an explicit inheritance action. */
		function SessionSubagentPicker(props) {
			if (!props.overrides || !props.access || !props.t || !props.store || !props.routes) return null;
			return (0, react_jsx_runtime.jsx)(MenuPortalScope, {
				standard: props,
				children: (0, react_jsx_runtime.jsx)(SessionSubagentPickerLoaded, {
					...props,
					overrides: props.overrides,
					store: props.store,
					routes: props.routes,
					access: props.access,
					t: props.t
				})
			});
		}
		function SessionSubagentPickerLoaded({ sessionId, overrides, store, routes, access, t, useSessions, locked, child }) {
			const routeSnap = (0, react.useSyncExternalStore)(routes.subscribe, () => routes.get(sessionId));
			(0, react.useEffect)(() => routes.watch(sessionId), [routes, sessionId]);
			const snap = (0, react.useSyncExternalStore)(overrides.subscribe, overrides.getSnapshot);
			const settings = (0, react.useSyncExternalStore)((listener) => store.subscribe(listener), () => store.getSnapshot());
			const subagent = useSessions((state) => state.byId[sessionId]?.origin === "subagent");
			const mainSelection = useSessions((state) => state.projectionsBySession[sessionId]?.values.modelSelection ?? state.byId[sessionId]?.projectionValues?.modelSelection);
			(0, react.useEffect)(() => {
				if (subagent) return;
				overrides.start();
				return () => {
					overrides.stop();
				};
			}, [overrides, subagent]);
			if (subagent || child === true) return null;
			const override = snap.value[sessionId];
			const defaultRoute = resolveCustomSelection(settings.value.subagent);
			const inherited = defaultRoute ?? mainSelection?.next ?? mainSelection?.lastUsed ?? access.currentSelection(sessionId);
			const state = routeSnap.value;
			const seams = state?.seams ?? [];
			const paused = lockPaused(seams);
			const problem = routeSnap.error ?? (paused ? void 0 : state?.error) ?? snap.error;
			const healthy = state?.health === "ready" && state.state === "ready" && !problem;
			const unverified = state?.state === "unverified";
			const statusLabel = healthy ? t("routeReady") : problem ? state?.state === "missing" ? t("routeSessionMissing") : state?.state === "blocked" ? t("routeBlocked") : t("routeUnavailable") : unverified ? t("routeUnverified") : t("statusLoading");
			const routeMessage = statusLabel;
			const write = async (selection) => {
				await overrides.set(sessionId, selection);
				const confirmed = await routes.refresh(sessionId);
				if (confirmed.health !== "ready" || !["ready", "unverified"].includes(confirmed.state)) throw new Error(confirmed.error ?? t("routeBlocked"));
			};
			return (0, react_jsx_runtime.jsxs)("div", {
				className: SessionSubagentPicker_module_css_default.wrap,
				children: [
					(0, react_jsx_runtime.jsx)(ModelPicker, {
						compact: true,
						disabled: locked || !state || state.health !== "ready",
						sessionId,
						access,
						value: state?.expected ?? override ?? inherited,
						onChange: (selection) => write(selection),
						placement: "top",
						roleLabel: t("chatSubagentRole"),
						sourceLabel: t(override ? "sessionSource" : defaultRoute ? "defaultSource" : "followingMain"),
						scopeHint: t("subagentScope"),
						t,
						seed: false
					}),
					!(paused && !problem) && (0, react_jsx_runtime.jsx)("span", {
						className: problem ? SessionSubagentPicker_module_css_default.error : SessionSubagentPicker_module_css_default.status,
						role: "status",
						"aria-label": statusLabel,
						title: statusLabel,
						children: problem ? `${routeMessage}: ${problem}` : healthy ? "✓" : unverified ? t("routeUnverifiedShort") : "…"
					}),
					seams.length > 0 && (0, react_jsx_runtime.jsxs)("details", {
						className: SessionSubagentPicker_module_css_default.seams,
						open: paused,
						children: [(0, react_jsx_runtime.jsx)("summary", {
							className: SessionSubagentPicker_module_css_default.seamFlag,
							title: t("seamWarning"),
							"aria-label": t("seamWarning"),
							children: "⚠"
						}), (0, react_jsx_runtime.jsx)(SeamNotice, {
							className: SessionSubagentPicker_module_css_default.seamPanel,
							reports: seams,
							t
						})]
					})
				]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/SessionModelControls.module.css.mjs
		var SessionModelControls_module_css_default = { "bar": "_7bFJ_W_bar" };
		//#endregion
		//#region lib/client/SessionModelControls.js
		function SessionModelControls(props) {
			return (0, react_jsx_runtime.jsxs)("div", {
				className: SessionModelControls_module_css_default.bar,
				children: [(0, react_jsx_runtime.jsx)(SessionModelPicker, { ...props }), (0, react_jsx_runtime.jsx)(SessionSubagentPicker, { ...props })]
			});
		}
		//#endregion
		//#region lib/client/plan-review.js
		/**
		* Local plan-review narrowing over the official question carrier.
		* The carrier (PendingQuestion/answer protocol) is owned by ui-user-questions;
		* only this pure narrowing lives here.
		*/
		/** The carrier kind is `question` or `plan-review`; both arrive as QuestionWait. */
		function isQuestionCarrier(pendingInteraction) {
			if (typeof pendingInteraction !== "object" || pendingInteraction === null) return false;
			const kind = pendingInteraction.kind;
			return kind === "question" || kind === "plan-review";
		}
		function planReviewOf(questions) {
			if (questions.length !== 1) return void 0;
			const question = questions[0];
			const intent = question.intent;
			if (intent?.kind !== "plan-review" || question.detail === void 0) return void 0;
			if (question.multiSelect === true) return void 0;
			const options = question.options ?? [];
			if (options.length > 2) return void 0;
			const approve = options.find((option) => option.label === intent.approve);
			if (approve === void 0) return void 0;
			const decline = options.find((option) => option.label !== intent.approve);
			return {
				id: question.id,
				question: question.question,
				plan: question.detail,
				approve,
				...decline === void 0 ? {} : { decline }
			};
		}
		//#endregion
		//#region lib/plan-routes.js
		/** Shared read-only route; safe for the client bundle. */
		const PLAN_MAIN_MODELS_ROUTE = "/_dsh/model-switch/plan-main-models";
		//#endregion
		//#region lib/client/PlanReviewPanel.js
		/**
		* Plan review shows the original main model that execution will restore, or
		* that execution keeps the current model when the plan saved none (no
		* planning model switched it).
		*/
		function tooltip(description) {
			return description === void 0 ? {} : { title: description };
		}
		function PlanReviewPanel({ pending, review, access, t }) {
			const [execution, setExecution] = (0, react.useState)({ kind: "loading" });
			const [attempt, setAttempt] = (0, react.useState)(0);
			const [busy, setBusy] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)(null);
			const markdownLabels = (0, react.useMemo)(() => ({
				code: {
					copyLabel: t("codeCopy"),
					copiedLabel: t("codeCopied")
				},
				footnotes: t("footnotes")
			}), [t]);
			(0, react.useEffect)(() => {
				let cancelled = false;
				setExecution({ kind: "loading" });
				(async () => {
					const response = await fetch(PLAN_MAIN_MODELS_ROUTE, {
						credentials: "same-origin",
						cache: "no-store"
					});
					if (!response.ok) throw new Error(t("planMainLoadError"));
					const result = await response.json().catch(() => ({}));
					if (!result.ok || typeof result.value !== "object" || result.value === null) throw new Error(t("planMainLoadError"));
					const main = result.value[pending.sessionId];
					if (main === void 0) {
						if (!cancelled) setExecution({ kind: "keeps" });
						return;
					}
					let label = main.model;
					try {
						label = ((await access.loadCatalog()).groups.find((group) => group.id === main.provider)?.models.find((row) => row.id === main.model))?.name ?? label;
					} catch {}
					if (main.reasoningEffort !== void 0) label += ` · ${main.reasoningEffort}`;
					if (!cancelled) setExecution({
						kind: "restores",
						label
					});
				})().catch((cause) => {
					if (!cancelled) setExecution({
						kind: "failed",
						message: cause instanceof Error ? cause.message : String(cause)
					});
				});
				return () => {
					cancelled = true;
				};
			}, [
				pending.sessionId,
				access,
				t,
				attempt
			]);
			const settle = (send) => {
				setBusy(true);
				setError(null);
				send().catch((cause) => {
					setBusy(false);
					setError(cause instanceof Error ? cause.message : String(cause));
				});
			};
			const decide = (label) => {
				settle(() => pending.answer({ answers: [{
					id: review.id,
					selected: [label]
				}] }));
			};
			const decline = review.decline;
			return (0, react_jsx_runtime.jsx)("div", {
				className: styles_module_css_default.frame,
				"data-plan-review-key": pending.key,
				"data-model-switch-plan": "",
				children: (0, react_jsx_runtime.jsxs)("section", {
					className: styles_module_css_default.card,
					"aria-label": review.question,
					children: [
						(0, react_jsx_runtime.jsxs)("div", {
							className: styles_module_css_default.strip,
							children: [(0, react_jsx_runtime.jsx)("span", { className: styles_module_css_default.dot }), t("planHeader")]
						}),
						(0, react_jsx_runtime.jsx)("div", {
							className: styles_module_css_default.body,
							"data-plan-review-scroll": true,
							children: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.MarkdownText, {
								text: review.plan,
								labels: markdownLabels
							})
						}),
						(0, react_jsx_runtime.jsxs)("div", {
							className: styles_module_css_default.footer,
							children: [(0, react_jsx_runtime.jsx)("div", {
								className: styles_module_css_default.feedback,
								role: "status",
								children: error
							}), (0, react_jsx_runtime.jsxs)("div", {
								className: styles_module_css_default.actions,
								children: [
									(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "ghost",
										icon: (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.IconEditOutlineMedium, { size: 14 }),
										disabled: busy,
										onClick: () => {
											settle(() => pending.dismiss());
										},
										children: t("planDiscuss")
									}),
									decline !== void 0 && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "outline",
										...tooltip(decline.description),
										disabled: busy,
										onClick: () => {
											decide(decline.label);
										},
										children: t("planDecline")
									}),
									execution.kind === "keeps" ? (0, react_jsx_runtime.jsx)("div", {
										className: styles_module_css_default.planPicker,
										children: t("planKeepsModel")
									}) : (0, react_jsx_runtime.jsxs)("div", {
										className: styles_module_css_default.planPicker,
										"aria-label": t("planModelLabel"),
										children: [
											t("planModelLabel"),
											"：",
											execution.kind === "restores" ? execution.label : execution.kind === "failed" ? (0, react_jsx_runtime.jsx)("span", {
												role: "alert",
												title: execution.message,
												children: t("planMainLoadError")
											}) : t("statusLoading"),
											execution.kind === "failed" && (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
												variant: "ghost",
												disabled: busy,
												onClick: () => setAttempt((value) => value + 1),
												children: t("retry")
											})
										]
									}),
									(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
										variant: "primary",
										...tooltip(review.approve.description),
										disabled: busy,
										onClick: () => {
											decide(review.approve.label);
										},
										children: t("planApprove")
									})
								]
							})]
						})
					]
				})
			});
		}
		//#endregion
		//#region lib/client/PlanReviewComposer.js
		/**
		* Composer-chain entry that claims plan-review waits (higher priority than stock).
		* The question carrier is the official ui-user-questions value; the plan-review
		* narrowing is local (plan-review.ts).
		*/
		/** Select only plan-review question waits. */
		function selectPlanReview({ pendingInteraction }) {
			if (!isQuestionCarrier(pendingInteraction)) return null;
			return planReviewOf(pendingInteraction.questions) !== void 0 ? pendingInteraction : null;
		}
		function PlanReviewComposer(props) {
			const { matched, access, t } = props;
			const review = (0, react.useMemo)(() => planReviewOf(matched.questions), [matched]);
			if (access === void 0 || t === void 0 || review === void 0) return null;
			return (0, react_jsx_runtime.jsx)(PlanReviewPanel, {
				pending: matched,
				review,
				access,
				t
			}, matched.key);
		}
		//#endregion
		//#region \0dsh-css:src/client/SubagentModelBadge.module.css.mjs
		var SubagentModelBadge_module_css_default = {
			"badge": "J8_rPa_badge",
			"details": "J8_rPa_details",
			"panel": "J8_rPa_panel"
		};
		//#endregion
		//#region lib/client/SubagentModelBadge.js
		/** Only host-acknowledged locks and admitted request facts are shown here. */
		/** Provider, model and effort ids of a route, or a dash without one. */
		const describeRoute = (value) => value ? `${value.provider}/${value.model}${value.reasoningEffort ? " · " + value.reasoningEffort : ""}` : "—";
		/**
		* The open panel sits below the badge, right-aligned to it and kept 12px
		* inside the viewport. The header clips whatever overflows it, so the panel
		* floats in a document-level layer at fixed coordinates.
		*/
		function badgePanelPosition(trigger, viewport) {
			const width = Math.min(400, Math.round(viewport.width * .85));
			const left = Math.max(12, Math.min(trigger.right - width, viewport.width - width - 12));
			const top = trigger.bottom + 6;
			return {
				left,
				top,
				width,
				maxHeight: Math.max(160, viewport.height - top - 12)
			};
		}
		function SubagentModelBadge(props) {
			if (!props.routes || !props.access || !props.t) return null;
			return (0, react_jsx_runtime.jsx)(MenuPortalScope, {
				standard: props,
				children: (0, react_jsx_runtime.jsx)(Loaded, {
					...props,
					routes: props.routes,
					access: props.access,
					t: props.t
				})
			});
		}
		function Loaded({ sessionId, useSessions, routes, access, t }) {
			const origin = useSessions((state) => state.byId[sessionId]?.origin);
			const snap = (0, react.useSyncExternalStore)(routes.subscribe, () => routes.get(sessionId));
			const [open, setOpen] = (0, react.useState)(false);
			const [position, setPosition] = (0, react.useState)(null);
			const triggerRef = (0, react.useRef)(null);
			const pressedInside = (0, react.useRef)(false);
			const mount = useMenuMount();
			const panelId = (0, react.useId)();
			(0, react.useEffect)(() => origin === "subagent" ? routes.watch(sessionId) : void 0, [
				routes,
				sessionId,
				origin
			]);
			(0, react.useLayoutEffect)(() => {
				if (!open) return;
				const place = () => {
					const trigger = triggerRef.current?.getBoundingClientRect();
					if (trigger !== void 0) setPosition(badgePanelPosition(trigger, {
						width: window.innerWidth,
						height: window.innerHeight
					}));
				};
				place();
				const reset = () => {
					pressedInside.current = false;
				};
				const outside = (event) => {
					if (pressedInside.current || triggerRef.current?.contains(event.target)) return;
					setOpen(false);
				};
				const escape = (event) => {
					if (event.key !== "Escape" || event.defaultPrevented) return;
					setOpen(false);
					triggerRef.current?.focus();
				};
				document.addEventListener("pointerdown", reset, true);
				document.addEventListener("pointerdown", outside);
				document.addEventListener("keydown", escape);
				window.addEventListener("resize", place);
				return () => {
					document.removeEventListener("pointerdown", reset, true);
					document.removeEventListener("pointerdown", outside);
					document.removeEventListener("keydown", escape);
					window.removeEventListener("resize", place);
					setPosition(null);
				};
			}, [open]);
			if (origin !== "subagent") return null;
			const status = snap.value;
			const source = status?.source;
			const sourceText = source ? t(source === "session" ? "sessionSource" : source === "default" ? "defaultSource" : source === "follow-main" ? "followingMain" : source === "inherited-lock" ? "routeInherited" : "routeConfirmed") : "—";
			const label = snap.error ? t("routeUnavailable") : status?.state === "blocked" ? t("routeBlocked") : status?.state === "confirmation-required" ? t("routeConfirmRequired") : status?.state === "locked" ? `${t("routeLocked")} · ${status.expected?.model}` : t("statusLoading");
			return (0, react_jsx_runtime.jsxs)("span", {
				className: SubagentModelBadge_module_css_default.details,
				"data-model-switch-badge": "",
				children: [(0, react_jsx_runtime.jsx)("button", {
					ref: triggerRef,
					type: "button",
					className: SubagentModelBadge_module_css_default.badge,
					"aria-haspopup": "dialog",
					"aria-expanded": open,
					"aria-controls": open ? panelId : void 0,
					onClick: () => {
						setOpen((value) => !value);
					},
					children: label
				}), open && position !== null && mount((0, react_jsx_runtime.jsxs)("div", {
					id: panelId,
					role: "dialog",
					"aria-label": label,
					className: SubagentModelBadge_module_css_default.panel,
					style: position,
					onPointerDown: () => {
						pressedInside.current = true;
					},
					children: [
						(0, react_jsx_runtime.jsx)(SeamNotice, {
							reports: status?.seams ?? [],
							t
						}),
						(snap.error || status?.error && !lockPaused(status.seams)) && (0, react_jsx_runtime.jsx)("p", {
							role: "alert",
							children: snap.error ?? status?.error
						}),
						status?.state === "confirmation-required" && status.parentId && (0, react_jsx_runtime.jsx)(ModelPicker, {
							sessionId,
							access,
							value: void 0,
							onChange: (selection) => routes.confirm(status.parentId, sessionId, selection),
							roleLabel: t("routeConfirm"),
							scopeHint: t("routeConfirmHint"),
							t
						}),
						status?.expected && (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
							(0, react_jsx_runtime.jsxs)("p", { children: [
								t("routeExpected"),
								": ",
								describeRoute(status.expected)
							] }),
							(0, react_jsx_runtime.jsxs)("p", { children: [
								t("routeActual"),
								": ",
								status.actual ? describeRoute(status.actual) : t("routeNoRequest")
							] }),
							(0, react_jsx_runtime.jsxs)("p", { children: [
								t("routeSource"),
								": ",
								sourceText
							] })
						] }),
						status?.conflict && (0, react_jsx_runtime.jsxs)("p", { children: [
							t("routeConflict"),
							": ",
							describeRoute(status.conflict)
						] })
					]
				}))]
			});
		}
		//#endregion
		//#region \0dsh-css:src/client/SubagentPanelDetails.module.css.mjs
		var SubagentPanelDetails_module_css_default = {
			"details": "YRZXNG_details",
			"error": "YRZXNG_error",
			"row": "YRZXNG_row"
		};
		//#endregion
		//#region lib/client/SubagentPanelDetails.js
		/** Hover-card body of one child row in the session panel: the child's model lock as the host reports it. */
		function SubagentPanelDetails({ itemId, routes, t }) {
			if (!routes || !t) return null;
			return (0, react_jsx_runtime.jsx)(ChildRoute, {
				childId: itemId,
				routes,
				t
			});
		}
		/** The lock state in words; the host status decides, never a local guess. */
		function lockState(snap, t) {
			if (snap.error !== void 0) return t("routeUnavailable");
			switch (snap.value?.state) {
				case void 0: return t("statusLoading");
				case "locked": return t("routeLocked");
				case "confirmation-required": return t("routeConfirmRequired");
				case "missing": return t("routeSessionMissing");
				case "blocked": return t("routeBlocked");
				default: return t("routeUnverifiedShort");
			}
		}
		function ChildRoute({ childId, routes, t }) {
			const snap = (0, react.useSyncExternalStore)(routes.subscribe, () => routes.get(childId));
			(0, react.useEffect)(() => routes.watch(childId), [routes, childId]);
			const status = snap.value;
			return (0, react_jsx_runtime.jsxs)("dl", {
				className: SubagentPanelDetails_module_css_default.details,
				"data-model-switch-details": "",
				children: [
					(0, react_jsx_runtime.jsxs)("div", {
						className: SubagentPanelDetails_module_css_default.row,
						children: [(0, react_jsx_runtime.jsx)("dt", { children: t("panelModel") }), (0, react_jsx_runtime.jsx)("dd", { children: describeRoute(status?.expected) })]
					}),
					(0, react_jsx_runtime.jsxs)("div", {
						className: SubagentPanelDetails_module_css_default.row,
						children: [(0, react_jsx_runtime.jsx)("dt", { children: t("panelLock") }), (0, react_jsx_runtime.jsx)("dd", { children: lockState(snap, t) })]
					}),
					status?.state === "blocked" && status.error !== void 0 && (0, react_jsx_runtime.jsx)("p", {
						className: SubagentPanelDetails_module_css_default.error,
						children: status.error
					})
				]
			});
		}
		//#endregion
		//#region lib/client/TeamworkSwitch.js
		function TeamworkSwitch({ enabled, locked, confirmDisable, requestDisableConfirmation, selectTeamMode, team, t }) {
			const [pending, setPending] = (0, react.useState)(false);
			const [failure, setFailure] = (0, react.useState)(null);
			const row = (0, react.useRef)(null);
			const descriptionId = (0, react.useId)();
			const title = team("command.title");
			const description = team("mode.description");
			const needsConfirmation = enabled && confirmDisable;
			(0, react.useLayoutEffect)(() => {
				if (!pending && row.current && document.activeElement === row.current) row.current.querySelector("button")?.focus({ preventScroll: true });
			}, [pending]);
			const change = async (next) => {
				if (locked || pending) return;
				if (!next && needsConfirmation) {
					requestDisableConfirmation();
					return;
				}
				if (row.current?.contains(document.activeElement)) row.current.focus({ preventScroll: true });
				setFailure(null);
				setPending(true);
				try {
					setFailure(await selectTeamMode(next));
				} catch (error) {
					setFailure(error instanceof Error ? error.message : String(error));
				} finally {
					setPending(false);
				}
			};
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [(0, react_jsx_runtime.jsxs)("div", {
				ref: row,
				className: ModelPicker_module_css_default.teamRow,
				tabIndex: -1,
				"aria-busy": pending,
				children: [
					(0, react_jsx_runtime.jsx)("span", {
						className: ModelPicker_module_css_default.teamLabel,
						children: title
					}),
					(0, react_jsx_runtime.jsxs)("span", {
						id: descriptionId,
						className: ModelPicker_module_css_default.teamHint,
						children: [pending ? t("statusSaving") : t(needsConfirmation ? "teamConfirmOff" : "teamImmediate"), (0, react_jsx_runtime.jsxs)("span", {
							className: ModelPicker_module_css_default.visuallyHidden,
							children: [" ", description]
						})]
					}),
					(0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Switch, {
						className: ModelPicker_module_css_default.teamToggle,
						checked: enabled,
						disabled: locked || pending,
						label: title,
						describedBy: descriptionId,
						title: description,
						onChange: change
					})
				]
			}), failure !== null && (0, react_jsx_runtime.jsx)("p", {
				role: "alert",
				className: ModelPicker_module_css_default.optionError,
				children: team("mode.failed", { message: failure })
			})] });
		}
		//#endregion
		//#region lib/client/NativeModelOptions.js
		/** Render native model options and their detail panes without taking ownership of their declared slots. */
		const OPTIONS = "conversation.input.model.options";
		const PANES = "conversation.input.model.pane";
		const TEAM = "agent-team";
		/** The dictionary namespace the client entry registers this plugin's copy under. */
		const OWN_LOCALE = "model-switch";
		const EMPTY_ENTRIES = [];
		const SLOT_READS = [
			"entriesOfSlot",
			"getVersion",
			"subscribe"
		];
		/** The registry reads `slots` lacks. Without any one of them this bridge shows no native entry. */
		function missingSlotReads(slots) {
			return SLOT_READS.filter((read) => typeof slots[read] !== "function");
		}
		/**
		* The stock picker remains the declarer of the options and pane slots. A
		* shadowing entry cannot declare them again (one declarer per slot). Read the
		* entries each slot renders instead of replacing native components or their
		* services.
		*/
		function nativeModelOptionsHost(slots, translate) {
			if (missingSlotReads(slots).length > 0) return void 0;
			const { entriesOfSlot, getVersion, subscribe } = slots;
			const cache = /* @__PURE__ */ new Map();
			const read = (key) => {
				const version = getVersion.call(slots, key);
				const hit = cache.get(key);
				if (hit?.version === version) return hit.entries;
				const entries = entriesOfSlot.call(slots, key) ?? EMPTY_ENTRIES;
				const kept = entries.length === 0 ? EMPTY_ENTRIES : entries;
				cache.set(key, {
					version,
					entries: kept
				});
				return kept;
			};
			return {
				options: () => read(OPTIONS),
				panes: () => read(PANES),
				subscribe: (listener) => {
					const options = subscribe.call(slots, OPTIONS, listener);
					const panes = subscribe.call(slots, PANES, listener);
					return () => {
						options();
						panes();
					};
				},
				translate
			};
		}
		/**
		* Whether this bridge can render the entry. Only the host renderer gives an
		* entry `renderSlot` for the children it declares and `useStore`/`actions`
		* for its store, so such entries stay with the native menu.
		*/
		function renderable(entry) {
			return typeof entry.component === "function" && entry.children === void 0 && entry.store === void 0;
		}
		/** The props an entry's own registration supplies, or none when it injects hooks only the host renderer binds. */
		function injected(entry, sessionId) {
			const value = entry.inject === void 0 ? {} : entry.inject(sessionId);
			if (value.hooks !== void 0 || value.keyedHooks !== void 0) return void 0;
			return value;
		}
		/** Registrations whose failure was already logged: one warning each. */
		const reported = /* @__PURE__ */ new WeakSet();
		/**
		* A React key per registration, as the host keys its own list entries: a new
		* registration under the same id or pane key gets a fresh boundary instead of
		* the failed state of the one it replaced.
		*/
		const entryKeys = /* @__PURE__ */ new WeakMap();
		let nextEntryKey = 0;
		function entryKey(entry) {
			let key = entryKeys.get(entry);
			if (key === void 0) {
				key = nextEntryKey++;
				entryKeys.set(entry, key);
			}
			return key;
		}
		/**
		* One native entry's crash boundary. The entry's inject runs inside it too,
		* so a throw from the registration shows `fallback` in its place and leaves
		* the rest of the menu, and the plugin's seat, standing.
		*/
		var EntryBoundary = class extends react.Component {
			state = { failed: false };
			static getDerivedStateFromError() {
				return { failed: true };
			}
			componentDidCatch(error) {
				const { slot, entry } = this.props;
				if (reported.has(entry)) return;
				reported.add(entry);
				console.warn(`model-switch: native entry "${entry.options.id ?? entry.options.key}" in ${slot} failed`, error);
			}
			render() {
				return this.state.failed ? this.props.fallback : this.props.children;
			}
		};
		/** An entry with the props a native menu gives it: standard, then its own inject, then the owner's controls. */
		function NativeEntry({ host, entry, sessionId, standard, controls }) {
			const value = (0, react.useMemo)(() => injected(entry, sessionId), [entry, sessionId]);
			if (value === void 0) return null;
			return (0, react.createElement)(entry.component, {
				...standard,
				...value,
				...controls,
				...entry.locale === void 0 ? {} : { t: host.translate(entry.locale) }
			});
		}
		function hasTeamSession(standard) {
			return typeof standard.sessionId === "string" && typeof standard.useSession === "function" && typeof standard.useSessions === "function" && typeof standard.useProjection === "function";
		}
		function TeamOptions({ host, pane, session, locked, dismiss, render }) {
			const { sessionId, useSession, useSessions, useProjection } = session;
			const addressedChild = useSession((snapshot) => snapshot.subagent !== null);
			const listedChild = useSessions((state) => state.byId[sessionId]?.origin === "subagent");
			const mode = useProjection("agentTeam");
			const selection = useProjection("modelSelection");
			const available = !addressedChild && !listedChild && mode !== void 0;
			const actions = (0, react.useMemo)(() => available ? injected(pane, sessionId) : void 0, [
				available,
				pane,
				sessionId
			]);
			if (!available) return render(null);
			const { selectTeamMode, requestDisableConfirmation } = actions ?? {};
			if (typeof mode.enabled !== "boolean" || typeof selectTeamMode !== "function" || typeof requestDisableConfirmation !== "function") return render();
			return render((0, react_jsx_runtime.jsx)(TeamworkSwitch, {
				enabled: mode.enabled,
				locked: locked || selection === void 0,
				confirmDisable: selection?.lastUsed !== null,
				selectTeamMode: (enabled) => selectTeamMode(enabled),
				requestDisableConfirmation: () => {
					dismiss();
					requestDisableConfirmation();
				},
				team: host.translate(TEAM),
				t: host.translate(OWN_LOCALE)
			}));
		}
		function OptionList({ rows, teamIndex, toggle, reportPresence, label }) {
			const inline = toggle != null;
			const present = rows.length > (toggle === null ? 1 : 0);
			(0, react.useLayoutEffect)(() => {
				if (inline) reportPresence(true, "inline");
				else reportPresence(present);
			}, [
				inline,
				present,
				reportPresence
			]);
			if (toggle === void 0) return rows;
			const before = rows.slice(0, teamIndex);
			const after = rows.slice(teamIndex + 1);
			if (toggle === null) return [...before, ...after];
			return (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				before.length > 0 && (0, react_jsx_runtime.jsx)("div", {
					role: "menu",
					"aria-label": label,
					children: before
				}),
				toggle,
				after.length > 0 && (0, react_jsx_runtime.jsx)("div", {
					role: "menu",
					"aria-label": label,
					children: after
				})
			] });
		}
		function NativeModelOptions({ host, sessionId, standard, reportPresence, dismissForConfirmation, ...controls }) {
			const entries = (0, react.useSyncExternalStore)(host.subscribe, host.options);
			const panes = (0, react.useSyncExternalStore)(host.subscribe, host.panes);
			const options = (0, react.useMemo)(() => entries.filter(renderable).sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0)), [entries]);
			const rows = options.map((entry) => (0, react_jsx_runtime.jsx)(EntryBoundary, {
				slot: OPTIONS,
				entry,
				fallback: null,
				children: (0, react_jsx_runtime.jsx)(NativeEntry, {
					host,
					entry,
					sessionId,
					standard,
					controls
				})
			}, entryKey(entry)));
			const teamIndex = options.findIndex((entry) => entry.options.id === TEAM && entry.locale === TEAM && !entry.inject);
			const pane = panes.find((entry) => entry.options.key === TEAM);
			const render = (toggle) => (0, react_jsx_runtime.jsx)(OptionList, {
				rows,
				teamIndex,
				toggle,
				reportPresence,
				label: host.translate(OWN_LOCALE)("modelOptionsLabel")
			});
			if (teamIndex < 0 || !pane?.inject || pane.locale !== TEAM || !renderable(pane) || !hasTeamSession(standard) || standard.sessionId !== sessionId) return render();
			return (0, react_jsx_runtime.jsx)(EntryBoundary, {
				slot: PANES,
				entry: pane,
				fallback: render(),
				children: (0, react_jsx_runtime.jsx)(TeamOptions, {
					host,
					pane,
					session: standard,
					locked: controls.locked,
					dismiss: dismissForConfirmation ?? controls.dismiss,
					render
				})
			}, `${entryKey(pane)}:${sessionId}`);
		}
		/** The pane registered under `paneKey`, given the same controls a native menu passes. */
		function NativeModelPane({ host, sessionId, standard, paneKey, ...controls }) {
			const entry = (0, react.useSyncExternalStore)(host.subscribe, host.panes).find((candidate) => candidate.options.key === paneKey);
			if (entry === void 0 || !renderable(entry)) return null;
			const t = host.translate(OWN_LOCALE);
			return (0, react_jsx_runtime.jsx)(EntryBoundary, {
				slot: PANES,
				entry,
				fallback: (0, react_jsx_runtime.jsx)("p", {
					className: ModelPicker_module_css_default.optionError,
					role: "alert",
					children: t("nativePaneFailed")
				}),
				children: (0, react_jsx_runtime.jsx)(NativeEntry, {
					host,
					entry,
					sessionId,
					standard,
					controls
				})
			}, entryKey(entry));
		}
		//#endregion
		//#region lib/client/index.js
		const NS = "model-switch";
		/**
		* Base client seams: every entry renders localized text into a slot. Each
		* entry injects any further service it needs, so a missing service removes
		* only that entry and the native DSH entry stays (ADR 0001). The host half
		* enforces the model lock regardless of what the client shows.
		*/
		const inject = ["slots", "locale"];
		/** Native entry id owning the deployment main-model default. */
		const AGENT_DEFAULT_MODEL_NS = "agent-default-model";
		/** Client services the chat model seat injects; the settings banner reports the same list. */
		const CHAT_CONTROLS_SEAMS = [
			"configForms",
			"remote",
			"remote.models",
			"remote.session",
			"sessions"
		];
		const ENTRY_SEAMS = [["chat-controls", CHAT_CONTROLS_SEAMS]];
		/** The host method a continuable child's chip saves through; without it the chip is read-only. */
		const CHILD_MODEL_SEAM = "remote.subagents.selectModelByUser";
		function unwrap(result) {
			if (!result.ok) throw new Error(result.error.message);
			return result.value;
		}
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), "model-switch: dictionaries");
			const t = ctx.locale.bind(NS);
			const overrides = new SessionOverrideStore();
			const routes = new RouteStatusStore();
			const remoteModels = () => ctx.get("remote.models");
			const remoteSubagents = () => ctx.get("remote.subagents");
			const present = (seam) => ctx.get(seam) !== void 0;
			const clientSeams = (host) => {
				const reports = ENTRY_SEAMS.map(([capability, seams]) => ({
					capability,
					missing: seams.filter((seam) => !present(seam)),
					mismatched: []
				})).filter((report) => report.missing.length > 0);
				if (reports.some((report) => report.capability === "chat-controls")) return reports;
				const unread = missingSlotReads(ctx.slots);
				if (unread.length > 0) reports.push({
					capability: "native-options",
					missing: unread.map((read) => `slots.${read}`),
					mismatched: []
				});
				const subagents = remoteSubagents();
				if (typeof subagents?.selectModelByUser === "function") return reports;
				if (!(subagents === void 0 && host.some((report) => report.missing.some((seam) => seam.startsWith("subagents."))))) reports.push({
					capability: "child-model",
					missing: [CHILD_MODEL_SEAM],
					mismatched: []
				});
				return reports;
			};
			const seams = async () => {
				try {
					const host = await fetchHostSeams();
					return { reports: [...host, ...clientSeams(host)] };
				} catch (cause) {
					return {
						reports: clientSeams([]),
						error: cause instanceof Error ? cause.message : String(cause)
					};
				}
			};
			let defaults;
			const currentSelection = (sessionId) => {
				const list = ctx.get("sessions")?.list.getSnapshot();
				const selection = list?.projectionsBySession[sessionId]?.values.modelSelection ?? list?.byId[sessionId]?.projectionValues?.modelSelection;
				return selection?.next ?? selection?.lastUsed ?? defaults?.getSnapshot().value;
			};
			let catalogRequest;
			let catalogExpires = 0;
			const access = {
				loadCatalog() {
					if (catalogRequest && Date.now() < catalogExpires) return catalogRequest;
					const models = remoteModels();
					const catalog = models?.catalog;
					if (typeof catalog !== "function") return Promise.reject(/* @__PURE__ */ new Error("DSH is missing the host seam remote.models.catalog"));
					catalogExpires = Date.now() + 15e3;
					catalogRequest = Promise.resolve().then(() => catalog.call(models)).then(unwrap).catch((cause) => {
						catalogRequest = void 0;
						throw cause;
					});
					return catalogRequest;
				},
				currentSelection
			};
			ctx.inject(["configForms"], (scope) => {
				const store = new ConfigStore(scope.configForms.get(MODEL_SWITCH_NS));
				const mainStore = new MainModelStore(scope.configForms.get(AGENT_DEFAULT_MODEL_NS));
				scope.effect(() => {
					defaults = mainStore;
					return () => {
						if (defaults === mainStore) defaults = void 0;
					};
				}, "model-switch: main default fallback");
				const settingsInject = () => ({
					store,
					mainStore,
					access,
					t,
					seams
				});
				scope.slots.inject("settings.section", () => scope.slots.register({
					name: "settings.section",
					id: "model-switch",
					order: 80,
					label: () => t("nav"),
					inject: settingsInject
				}, SettingsSection));
				scope.inject(CHAT_CONTROLS_SEAMS, (seat) => {
					const remote = seat.remote;
					const sessions = seat.sessions;
					/**
					* Where the host takes this session's model choice: the session's own
					* entry, or for a continuable child (optional seat
					* `remote.subagents.selectModelByUser`) the child entry, whose choice
					* the host half keeps in the child's lock. Read at each save.
					*/
					const selectorFor = (sessionId) => {
						const address = sessions.subagentAddress(sessionId);
						if (address === void 0) return async (selection) => {
							unwrap(await remote.session.selectModel({
								sessionId,
								...selection
							}));
						};
						const subagents = remoteSubagents();
						const choose = subagents?.selectModelByUser;
						if (address.mode !== "continuable" || typeof choose !== "function") return void 0;
						return async (selection) => {
							unwrap(await choose.call(subagents, {
								childSessionId: sessionId,
								...selection
							}));
							routes.refresh(sessionId).catch(() => {});
						};
					};
					seat.slots.inject("conversation.input.model", () => seat.slots.register({
						name: "conversation.input.model",
						priority: -1,
						locale: NS,
						inject: (sessionId) => {
							const native = nativeModelOptionsHost(seat.slots, (namespace) => seat.locale.bind(namespace));
							const address = sessions.subagentAddress(sessionId);
							const selectable = selectorFor(sessionId) !== void 0;
							return {
								access,
								mainStore,
								t,
								overrides,
								store,
								routes,
								child: address !== void 0,
								select: selectable ? (selection) => {
									const select = selectorFor(sessionId);
									if (select === void 0) return Promise.reject(new Error(t("childModelUnavailable")));
									return select(selection);
								} : void 0,
								...selectable || address?.mode !== "continuable" ? {} : { missingSeam: CHILD_MODEL_SEAM },
								...native === void 0 ? {} : {
									renderNativeOptions: (standard, controls) => (0, react_jsx_runtime.jsx)(NativeModelOptions, {
										host: native,
										sessionId,
										standard,
										...controls
									}),
									renderNativePane: (standard, paneKey, controls) => (0, react_jsx_runtime.jsx)(NativeModelPane, {
										host: native,
										sessionId,
										standard,
										paneKey,
										...controls
									})
								}
							};
						}
					}, SessionModelControls));
				});
			});
			const planInject = () => ({
				access,
				t
			});
			ctx.slots.inject("conversation.composer", () => ctx.slots.register({
				name: "conversation.composer",
				select: selectPlanReview,
				priority: -10,
				locale: NS,
				inject: planInject
			}, PlanReviewComposer));
			const badgeInject = () => ({
				routes,
				access,
				t
			});
			ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
				name: "conversation.session.header.actions",
				id: "model-switch-badge",
				order: 5,
				inject: badgeInject
			}, SubagentModelBadge));
			const detailsInject = () => ({
				routes,
				t
			});
			ctx.slots.inject("conversation.session.panel.activity.item.details", () => ctx.slots.register({
				name: "conversation.session.panel.activity.item.details",
				key: "subagents",
				priority: 1,
				inject: detailsInject
			}, SubagentPanelDetails));
		}
		//#endregion
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
	meta: () => ({ stylesheets: {
		"src/client/ModelPicker.module.css": { text: () => ".ByUlLW_root{min-width:0;position:relative}.ByUlLW_trigger{border:1px solid var(--dsw-alias-border-l2,#dedee3);background:var(--dsw-alias-bg-layer-1,#fff);min-width:0;max-width:248px;height:30px;color:var(--dsw-alias-label-primary,#27272f);font:inherit;cursor:pointer;border-radius:8px;outline:none;align-items:center;gap:6px;padding:0 8px;font-size:13px;line-height:20px;display:inline-flex}.ByUlLW_trigger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_trigger:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5269dc);outline-offset:2px}.ByUlLW_trigger:disabled{opacity:.6;cursor:default}.ByUlLW_role{color:var(--dsw-alias-label-secondary,#555560);flex:none;font-weight:400}.ByUlLW_triggerLabel{text-overflow:ellipsis;white-space:nowrap;min-width:0;max-width:168px;font-weight:500;overflow:hidden}.ByUlLW_triggerEffort{color:var(--dsw-alias-label-secondary,#555560);flex:none}.ByUlLW_chevron{width:12px;height:12px;color:var(--dsw-alias-label-tertiary,#777784);flex:none;transition:transform .12s ease-out}.ByUlLW_trigger[aria-expanded=true] .ByUlLW_chevron{transform:rotate(180deg)}.ByUlLW_menu{z-index:10000;border:1px solid var(--dsw-alias-border-l2,#dedee3);background:var(--dsw-alias-bg-layer-1,#fff);width:min(360px,100vw - 24px);color:var(--dsw-alias-label-primary,#27272f);box-sizing:border-box;border-radius:14px;flex-direction:column;padding:8px;display:flex;position:fixed;overflow:hidden;box-shadow:0 12px 40px #0002,0 2px 8px #0001}.ByUlLW_menuWithNativeOptions:has(>.ByUlLW_nativeOptions:not(:empty),>.ByUlLW_pane){z-index:1099}.ByUlLW_menu:has(.ByUlLW_teamRow){overscroll-behavior:contain;overflow-y:auto}.ByUlLW_menu[data-upwards=true]{transform:translateY(-100%)}.ByUlLW_menuHeader{justify-content:space-between;align-items:center;gap:12px;padding:3px 4px 9px;font-size:13px;font-weight:600;display:flex}.ByUlLW_source{color:var(--dsw-alias-state-business-primary,#5269dc);background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#5269dc) 9%, transparent);border-radius:4px;padding:2px 6px;font-size:10px;font-weight:500}.ByUlLW_search{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#dedee3);background:var(--dsw-alias-interactive-bg-hover,#f3f3f7);width:100%;height:34px;color:inherit;font:inherit;border-radius:8px;outline:none;flex:none;padding:0 10px;font-size:12px}.ByUlLW_search:focus{border-color:var(--dsw-alias-state-business-primary,#5269dc)}.ByUlLW_groups{overscroll-behavior:contain;flex:auto;min-height:44px;padding-top:4px;scroll-padding-top:26px;overflow-y:auto}.ByUlLW_group+.ByUlLW_group{border-top:1px solid var(--dsw-alias-border-l2,#dedee3);margin-top:5px;padding-top:4px}.ByUlLW_groupTitle{color:var(--dsw-alias-label-tertiary,#777784);margin:0;padding:6px 5px;font-size:10px;font-weight:600;line-height:14px;display:block}.ByUlLW_group>.ByUlLW_groupTitle{z-index:1;background:var(--dsw-alias-bg-layer-1,#fff);position:sticky;top:-4px}.ByUlLW_modelRow{align-items:center;gap:2px;display:flex}.ByUlLW_option{min-width:0;min-height:34px;color:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:8px;outline:none;flex:1;align-items:center;gap:8px;padding:5px 8px;display:flex}.ByUlLW_option:hover:not(:disabled),.ByUlLW_option:focus-visible{background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_option:disabled{opacity:.6;cursor:default}.ByUlLW_selected{background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#5269dc) 8%, transparent)}.ByUlLW_optionCopy{flex-direction:column;flex:1;gap:2px;min-width:0;display:flex}.ByUlLW_modelName{font-size:12px;font-weight:500;line-height:17px}.ByUlLW_description{color:var(--dsw-alias-label-tertiary,#777784);font-size:10px;line-height:15px}.ByUlLW_modelName,.ByUlLW_description{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}.ByUlLW_check{width:14px;color:var(--dsw-alias-state-business-primary,#5269dc);flex:none}.ByUlLW_effortSection{flex:none;padding:4px 0 10px}.ByUlLW_efforts{flex-wrap:wrap;gap:4px;display:flex}.ByUlLW_effort{border:1px solid var(--dsw-alias-border-l2,#dedee3);height:25px;color:var(--dsw-alias-label-secondary,#555560);cursor:pointer;font:inherit;white-space:nowrap;background:0 0;border-radius:6px;outline:none;padding:0 8px;font-size:10px;transition:transform .1s ease-out}.ByUlLW_effort:hover:not(:disabled):not([aria-pressed=true]){background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_effort:active:not(:disabled){transform:scale(.96)}.ByUlLW_effort:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5269dc);outline-offset:1px}.ByUlLW_effort:disabled{opacity:.6;cursor:default}.ByUlLW_effort[aria-pressed=true]{border-color:var(--dsw-alias-state-business-primary,#5269dc);color:var(--dsw-alias-state-business-primary,#5269dc);background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#5269dc) 9%, transparent)}.ByUlLW_effort[data-stale=true]{color:var(--dsw-alias-label-tertiary,#777784);opacity:.55;text-decoration:line-through}.ByUlLW_rowChips{flex:none;align-items:center;gap:6px;padding:0 6px 0 2px;display:flex}.ByUlLW_rowChip{height:24px;padding:0 7px}.ByUlLW_chipWrap{display:inline-flex;position:relative}.ByUlLW_chipStar,.ByUlLW_rowStar{color:var(--dsw-alias-state-business-primary,#5269dc);cursor:pointer;border:0;outline:none;padding:0;line-height:1;transition:opacity .12s ease-out,transform .12s ease-out}.ByUlLW_chipStar{background:var(--dsw-alias-bg-layer-1,#fff);width:16px;height:16px;box-shadow:0 0 0 1px var(--dsw-alias-border-l2,#dedee3), 0 1px 3px #0002;opacity:0;pointer-events:none;border-radius:50%;justify-content:center;align-items:center;font-size:9px;display:inline-flex;position:absolute;top:-7px;right:-6px;transform:scale(.85)}.ByUlLW_rowStar{opacity:0;pointer-events:none;background:0 0;border-radius:7px;flex:none;width:28px;height:28px;margin-right:4px;font-size:15px}.ByUlLW_chipWrap:hover .ByUlLW_chipStar,.ByUlLW_chipWrap:focus-within .ByUlLW_chipStar,.ByUlLW_chipWrap[data-ghost=true] .ByUlLW_chipStar,.ByUlLW_modelRow:hover .ByUlLW_rowStar,.ByUlLW_modelRow:focus-within .ByUlLW_rowStar,.ByUlLW_modelRow[data-ghost=true] .ByUlLW_rowStar{opacity:1;pointer-events:auto;transform:none}.ByUlLW_chipStar:hover:not(:disabled),.ByUlLW_rowStar:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_chipStar:active:not(:disabled),.ByUlLW_rowStar:active:not(:disabled){transform:scale(.9)}.ByUlLW_chipStar:disabled,.ByUlLW_rowStar:disabled{color:var(--dsw-alias-label-tertiary,#888894);cursor:default}.ByUlLW_chipWrap[data-ghost=true] .ByUlLW_effort{color:var(--dsw-alias-label-tertiary,#777784);background:0 0;border-style:dashed}.ByUlLW_chipWrap[data-ghost=true] .ByUlLW_chipStar,.ByUlLW_modelRow[data-ghost=true] .ByUlLW_rowStar{color:var(--dsw-alias-label-tertiary,#888894)}@media (hover:none){.ByUlLW_chipStar,.ByUlLW_rowStar{opacity:1;pointer-events:auto;transform:none}}@media (pointer:coarse){.ByUlLW_option{min-height:44px}}.ByUlLW_clear{border:0;border-top:1px solid var(--dsw-alias-border-l2,#dedee3);width:100%;color:var(--dsw-alias-label-secondary,#555560);text-align:left;font:inherit;cursor:pointer;background:0 0;flex:none;justify-content:space-between;align-items:center;margin-top:5px;padding:9px 8px;font-size:12px;display:flex}.ByUlLW_scopeHint{color:var(--dsw-alias-label-tertiary,#777784);border-top:1px solid var(--dsw-alias-border-l2,#dedee3);flex:none;padding:8px 4px 3px;font-size:10px;line-height:15px}.ByUlLW_status,.ByUlLW_empty,.ByUlLW_muted{color:var(--dsw-alias-label-tertiary,#777784);padding:14px 7px;font-size:12px}.ByUlLW_error{background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#c0392b) 8%, transparent);color:var(--dsw-alias-state-error-primary,#c0392b);overflow-wrap:anywhere;border-radius:7px;justify-content:space-between;gap:8px;margin-top:6px;padding:8px;font-size:11px;line-height:16px;display:flex}.ByUlLW_retry{color:inherit;font:inherit;cursor:pointer;background:0 0;border:0;flex:none;padding:0}.ByUlLW_warning{color:var(--dsw-alias-label-tertiary,#777784);padding:6px 4px;font-size:10px}@media (width<=640px){.ByUlLW_trigger{max-width:190px}.ByUlLW_triggerEffort{display:none}}.ByUlLW_nativeOptions{box-sizing:border-box;border-top:1px solid var(--dsw-alias-border-l2,#dedee3);flex:none;min-height:44px;padding:6px 0}.ByUlLW_nativeOptions:empty{display:none}.ByUlLW_teamRow{border-radius:var(--dsw-radius-md,8px);align-items:center;gap:8px;min-height:34px;padding:0 8px;display:flex;position:relative}.ByUlLW_teamLabel{overflow-wrap:anywhere;flex:1;min-width:0;font-size:13px;line-height:20px}.ByUlLW_teamHint{min-width:0;color:var(--dsw-alias-label-secondary,#555560);overflow-wrap:anywhere;font-size:12px;line-height:18px}.ByUlLW_teamRow .ByUlLW_teamToggle{flex:none;position:static}.ByUlLW_teamToggle:after{content:\"\";border-radius:var(--dsw-radius-md,8px);position:absolute;inset:0}.ByUlLW_teamRow:focus-visible,.ByUlLW_teamRow .ByUlLW_teamToggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5269dc);outline-offset:2px}@media (hover:hover){.ByUlLW_teamRow:has(.ByUlLW_teamToggle:not(:disabled)):hover,.ByUlLW_cancel:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}}@media (pointer:coarse){.ByUlLW_teamRow{min-height:44px}}.ByUlLW_optionError{overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary,#c0392b);margin:0;padding:6px 8px;font-size:12px;line-height:18px}.ByUlLW_pane{outline:none;flex-direction:column;flex:auto;min-height:120px;display:flex}.ByUlLW_paneHeader{border-bottom:1px solid var(--dsw-alias-border-l2,#dedee3);align-items:center;gap:4px;padding:0 0 6px;display:flex}.ByUlLW_paneBack{width:28px;height:28px;color:var(--dsw-alias-label-secondary,#555560);cursor:pointer;background:0 0;border:0;border-radius:7px;outline:none;flex:none;justify-content:center;align-items:center;padding:0;display:inline-flex}.ByUlLW_paneBack:hover,.ByUlLW_paneBack:focus-visible{background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_paneBack svg{width:14px;height:14px}.ByUlLW_paneTitle{text-overflow:ellipsis;white-space:nowrap;min-width:0;font-size:12px;font-weight:600;overflow:hidden}.ByUlLW_paneBody{overscroll-behavior:contain;flex:auto;min-height:0;padding-top:6px;overflow-y:auto}.ByUlLW_compact .ByUlLW_trigger{border-radius:var(--dsw-radius-sm,6px);background:0 0;border-color:#0000;gap:5px;max-width:260px;height:28px;padding:0 6px 0 8px}.ByUlLW_compact .ByUlLW_trigger:hover:not(:disabled),.ByUlLW_compact .ByUlLW_trigger[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_compact .ByUlLW_triggerLabel{max-width:140px;display:var(--dsh-composer-model-text-display,block)}.ByUlLW_compact .ByUlLW_triggerEffort{display:var(--dsh-composer-model-text-display,inline)}.ByUlLW_stretch .ByUlLW_trigger{width:100%;max-width:none;height:36px;padding:0 11px}.ByUlLW_stretch .ByUlLW_triggerLabel{text-align:left;flex:1;max-width:none}.ByUlLW_stretch .ByUlLW_triggerEffort{display:inline}@media (width<=640px){.ByUlLW_compact .ByUlLW_triggerEffort{display:none}}.ByUlLW_clear[aria-pressed=true]{color:var(--dsw-alias-state-business-primary,#5269dc)}.ByUlLW_selectionEditor{border-top:1px solid var(--dsw-alias-border-l2,#dedee3);flex:none;padding:10px 4px 2px}.ByUlLW_draftSummary{align-items:center;gap:8px;min-width:0;display:flex}.ByUlLW_draftCopy{flex-direction:column;flex:1;gap:2px;min-width:0;display:flex}.ByUlLW_favoriteToggle{width:30px;height:30px;color:var(--dsw-alias-label-tertiary,#888894);cursor:pointer;background:0 0;border:0;border-radius:7px;outline:none;flex:none;justify-content:center;align-items:center;padding:0;font-size:17px;line-height:1;transition:transform .1s ease-out;display:inline-flex}.ByUlLW_favoriteToggle[aria-pressed=true]{color:var(--dsw-alias-state-business-primary,#5269dc)}.ByUlLW_favoriteToggle:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,#f3f3f7)}.ByUlLW_favoriteToggle:active:not(:disabled){transform:scale(.96)}.ByUlLW_favoriteToggle:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5269dc);outline-offset:1px}.ByUlLW_favoriteToggle:disabled{opacity:.4;cursor:default}.ByUlLW_star{display:inline-block}.ByUlLW_notice{color:var(--dsw-alias-label-tertiary,#777784);margin:6px 0 0;font-size:10px;line-height:15px}.ByUlLW_visuallyHidden{clip-path:inset(50%);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}.ByUlLW_effortUnavailable{color:var(--dsw-alias-label-tertiary,#777784);margin:6px 0 10px;font-size:10px}.ByUlLW_confirmActions{justify-content:flex-end;align-items:center;gap:8px;padding-top:4px;display:flex}.ByUlLW_cancel,.ByUlLW_apply{border:1px solid var(--dsw-alias-border-l2,#dedee3);height:30px;font:inherit;cursor:pointer;border-radius:7px;padding:0 13px;font-size:12px}.ByUlLW_cancel{color:var(--dsw-alias-label-secondary,#555560);background:0 0}.ByUlLW_apply{background:var(--dsw-alias-state-business-primary,#5269dc);color:#fff;border-color:#0000}.ByUlLW_applyModel{background:var(--dsw-alias-button-primary-fill,#0f1115);color:var(--dsw-alias-label-primary-foreground,#fff)}.ByUlLW_applyModel:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#43464b)}.ByUlLW_cancel:disabled,.ByUlLW_apply:disabled{opacity:.5;cursor:default}.ByUlLW_cancel:focus-visible,.ByUlLW_apply:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#5269dc);outline-offset:2px}@media (prefers-reduced-motion:reduce){.ByUlLW_teamToggle>*,.ByUlLW_effort,.ByUlLW_favoriteToggle,.ByUlLW_chevron{transition:none}.ByUlLW_chipStar,.ByUlLW_rowStar{transition:opacity .12s ease-out;transform:none}.ByUlLW_effort:active:not(:disabled),.ByUlLW_favoriteToggle:active:not(:disabled),.ByUlLW_chipStar:active:not(:disabled),.ByUlLW_rowStar:active:not(:disabled){transform:none}}" },
		"src/client/SessionModelControls.module.css": { text: () => "._7bFJ_W_bar{flex-wrap:wrap;justify-content:flex-end;align-items:center;gap:10px;min-width:0;display:flex}" },
		"src/client/SessionSubagentPicker.module.css": { text: () => ".QZ6UCa_wrap{align-items:center;min-width:0;display:inline-flex;position:relative}.QZ6UCa_error{max-width:280px;color:var(--dsw-alias-state-error-primary,#c0392b);background:var(--dsw-specific-menu,#fff);border:1px solid var(--dsw-alias-border-l2,#dedee3);overflow-wrap:anywhere;border-radius:8px;padding:6px 9px;font-size:10px;line-height:15px;position:absolute;bottom:calc(100% + 6px);right:0;box-shadow:0 4px 18px #0002}.QZ6UCa_status{color:var(--dsw-alias-state-success-primary,#38845a);padding:0 4px;font-size:13px;line-height:20px}.QZ6UCa_seams{position:relative}.QZ6UCa_seamFlag{cursor:pointer;color:var(--dsw-alias-state-warning-primary,#b7791f);padding:0 4px;font-size:11px;list-style:none}.QZ6UCa_seamFlag::-webkit-details-marker{display:none}.QZ6UCa_seamPanel{z-index:30;width:min(320px,80vw);color:var(--dsw-alias-label-primary,#27272f);background:var(--dsw-specific-menu,#fff);border:1px solid var(--dsw-alias-border-l2,#dedee3);overflow-wrap:anywhere;border-radius:8px;padding:8px 10px;font-size:11px;line-height:17px;position:absolute;bottom:calc(100% + 6px);right:0;box-shadow:0 4px 18px #0002}.QZ6UCa_seamPanel p{margin:0 0 4px}.QZ6UCa_seamPanel p:last-child{margin-bottom:0}" },
		"src/client/SubagentModelBadge.module.css": { text: () => ".J8_rPa_badge{min-width:0;max-width:220px;color:var(--dsw-alias-label-tertiary);font:inherit;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;background:0 0;border:0;border-radius:12px;align-items:center;margin:0;padding:2px 8px;font-size:12px;font-weight:500;line-height:18px;display:inline-flex;overflow:hidden}.J8_rPa_details{min-width:0;max-width:340px;font-size:12px;display:inline-flex}.J8_rPa_panel{z-index:1000;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#ddd);background:var(--dsw-specific-menu,#fff);color:var(--dsw-alias-label-primary,#222);overflow-wrap:anywhere;border-radius:10px;padding:16px;font-size:12px;position:fixed;overflow:auto;box-shadow:0 6px 24px #0002}.J8_rPa_panel p{margin:6px 0}" },
		"src/client/SubagentPanelDetails.module.css": { text: () => ".YRZXNG_details{flex-direction:column;gap:2px;margin:6px 0 0;font-size:12px;line-height:18px;display:flex}.YRZXNG_row{gap:8px;min-width:0;display:flex}.YRZXNG_row dt{color:var(--dsw-alias-label-tertiary,#777784);flex:none}.YRZXNG_row dd{overflow-wrap:anywhere;min-width:0;color:var(--dsw-alias-label-primary,#27272f);margin:0}.YRZXNG_error{overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary,#c0392b);margin:2px 0 0}" },
		"src/client/styles.module.css": { text: () => "._0K34_a_section{width:100%;max-width:820px;color:var(--dsw-alias-label-primary,#27272f);flex-direction:column;gap:16px;padding:6px 0 26px;display:flex}._0K34_a_settingsHeader{justify-content:space-between;align-items:center;gap:16px;padding-bottom:4px;display:flex}._0K34_a_title{margin:0;font-size:18px;font-weight:600;line-height:26px}._0K34_a_saveStatus{color:var(--dsw-alias-label-tertiary,#777784);flex:none;font-size:11px}._0K34_a_settingsList{container-type:inline-size}._0K34_a_settingRow{border-bottom:1px solid var(--dsw-alias-border-l2,#dedee3);grid-template-columns:minmax(0,1fr) minmax(220px,320px);align-items:center;gap:24px;padding:24px 0;display:grid}._0K34_a_settingRow:first-child{padding-top:12px}._0K34_a_settingRow:last-child{border-bottom:0}._0K34_a_settingCopy,._0K34_a_settingControl{min-width:0}._0K34_a_settingTitle{margin:0;font-size:13px;font-weight:600;line-height:20px}._0K34_a_settingHint{color:var(--dsw-alias-label-tertiary,#777784);margin:6px 0 0;font-size:11px;line-height:18px}@container (width<=580px){._0K34_a_settingRow{grid-template-columns:minmax(0,1fr);gap:12px;padding:20px 0}}._0K34_a_error{color:var(--dsw-alias-state-error-primary,#c0392b);margin:0;font-size:11px;line-height:18px}._0K34_a_frame{width:100%}._0K34_a_card{border:1px solid var(--dsw-alias-border-l2,#dedee3);background:var(--dsw-alias-bg-layer-1,#fff);border-radius:14px;overflow:hidden}._0K34_a_strip{color:var(--dsw-alias-label-primary,#27272f);background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#5269dc) 6%, transparent);align-items:center;gap:8px;padding:13px 16px;font-size:12px;font-weight:600;display:flex}._0K34_a_dot{background:var(--dsw-alias-state-business-primary,#5269dc);border-radius:50%;width:6px;height:6px}._0K34_a_body{max-height:min(42vh,28rem);padding:15px 18px;overflow:auto}._0K34_a_footer{border-top:1px solid var(--dsw-alias-border-l2,#dedee3);flex-direction:column;gap:10px;padding:13px 16px;display:flex}._0K34_a_feedback{color:var(--dsw-alias-state-error-primary,#c0392b);font-size:11px}._0K34_a_feedback:empty{display:none}._0K34_a_actions{flex-wrap:wrap;align-items:center;gap:8px;display:flex}._0K34_a_actions>:last-child{margin-left:auto}._0K34_a_planPicker{align-items:center;min-width:0;display:flex}._0K34_a_seamBanner{border:1px solid color-mix(in srgb, var(--dsw-alias-state-warning-primary,#b7791f) 40%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-warning-primary,#b7791f) 8%, transparent);overflow-wrap:anywhere;border-radius:10px;padding:10px 12px;font-size:12px;line-height:19px}._0K34_a_seamBanner p{margin:0 0 6px}._0K34_a_seamBanner p:last-child{color:var(--dsw-alias-label-tertiary,#777784);margin-bottom:0}._0K34_a_seamBanner code{font-size:11px}" }
	} })
});

//# sourceMappingURL=client.js.map
//# dsh-bundle-inputs sha256=2731e1338f8ee8b02f6e85832efc9007aa958a6c8ff65dcf34639db705017550 files=lib/client/ModelPicker.js,lib/client/NativeModelOptions.js,lib/client/PlanReviewComposer.js,lib/client/PlanReviewPanel.js,lib/client/SeamNotice.js,lib/client/SessionModelControls.js,lib/client/SessionModelPicker.js,lib/client/SessionSubagentPicker.js,lib/client/SettingsSection.js,lib/client/SubagentModelBadge.js,lib/client/SubagentPanelDetails.js,lib/client/TeamworkSwitch.js,lib/client/config-store.js,lib/client/index.js,lib/client/locales.js,lib/client/menu-position.js,lib/client/model-labels.js,lib/client/model-preferences.js,lib/client/plan-review.js,lib/client/route-status-store.js,lib/client/session-overrides-store.js,lib/plan-routes.js,lib/route-contract.js,lib/shared.js,src/client/ModelPicker.module.css,src/client/SessionModelControls.module.css,src/client/SessionSubagentPicker.module.css,src/client/SubagentModelBadge.module.css,src/client/SubagentPanelDetails.module.css,src/client/styles.module.css,tsdown.config.ts
