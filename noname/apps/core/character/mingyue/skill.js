import { lib, game, ui, get, ai, _status } from "noname";

/**
 * 【强袭】的参数X：被弃置武器牌的攻击距离。
 * 单张牌调用 getEquipRange 时返回的就是该武器牌自身的攻击距离（见 library/element/player.js 的 getEquipRange）。
 * @param { Player } player
 * @param { Card } card
 * @returns { number }
 */
function qiangxiRange(player, card) {
	return Math.max(0, player.getEquipRange([card]));
}

/**
 * 【强袭】实际可以指定的目标数。
 * X 可能大于场上除自己以外的存活角色数（如【麒麟弓】的攻击距离为5），
 * 此时按「有多少角色就指定多少角色」处理，避免技能因无法凑够目标而卡死。
 * @param { Player } player
 * @param { Card } card
 * @returns { number }
 */
function qiangxiTargetNum(player, card) {
	return Math.min(
		qiangxiRange(player, card),
		game.countPlayer(current => current !== player)
	);
}

/** @type { importCharacterConfig["skill"] } */
const skills = {
	//星典韦
	xingqiangxi: {
		//复用典韦原版【强袭】的语音资源（audio/skill/qiangxi1.mp3 等），避免引用不存在的音频
		audio: "qiangxi",
		enable: "phaseUse",
		usable: 1,
		position: "he",
		filter(event, player) {
			if (!player.hasCard(card => get.subtype(card) === "equip1", "he")) {
				return false;
			}
			return game.hasPlayer(current => lib.skill.xingqiangxi.filterTarget(null, player, current));
		},
		filterCard(card) {
			return get.subtype(card) === "equip1";
		},
		selectCard() {
			return 1;
		},
		filterTarget(card, player, target) {
			//牌面只写「对X名角色」，未限定「其他角色」；此处与仓库内既有的【强袭】（qiangxi/olqiangxi）保持一致，排除自己
			return target !== player;
		},
		selectTarget() {
			const player = _status.event.player;
			const card = ui.selected.cards[0];
			//未选择武器牌时目标数不可确定，先锁死目标选择，保证X必定由所弃置的武器牌决定
			if (!card) {
				return [0, 0];
			}
			const num = qiangxiTargetNum(player, card);
			return [num, num];
		},
		filterOk() {
			const player = _status.event.player;
			const card = ui.selected.cards[0];
			//更换武器牌后已选目标数可能不再匹配，这里做最终校验（X名角色）
			if (!card) {
				return false;
			}
			return ui.selected.targets.length === qiangxiTargetNum(player, card);
		},
		check(card) {
			const player = get.player();
			//攻击距离超出自方可收益目标数时会伤到自己人，人机优先留下射程合适的武器
			const enemyNum = game.countPlayer(current => current !== player && get.damageEffect(current, player, player) > 0);
			if (enemyNum < qiangxiRange(player, card)) {
				return -1;
			}
			return 8 - get.value(card);
		},
		async content(event, trigger, player) {
			//目标数已由 selectTarget/filterOk 按「弃置武器牌的攻击距离」限制完毕，此处逐一对目标造成1点伤害
			for (const target of event.targets) {
				player.line(target, "fire");
				await target.damage({ source: player, num: 1, nocard: true });
			}
		},
		ai: {
			damage: true,
			order: 7,
			threaten: 1.5,
			result: {
				target(player, target) {
					//第三个参数用target：ai.result.target 的返回值按「目标自身」的得失评估，交由引擎再乘态度
					return get.damageEffect(target, player, target);
				},
			},
		},
	},
	xinghuzhu: {
		trigger: { global: "gameStart" },
		forced: true,
		//标记显示「主」：storage.xinghuzhu 为 [主] 组成的数组（markAuto 写入），intro 用 players 渲染
		intro: { content: "players" },
		//技能被移除时一并清空 storage.xinghuzhu 与标记
		onremove: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget("请选择一名角色，令其成为你的【主】", true, (card, player, target) => {
					//自己不能成为自己的【主】
					return target !== player;
				})
				.set("prompt2", "拥有【主】的角色被指定为牌的目标时，由你代替其成为目标")
				.set("ai", target => {
					const player = get.player();
					//优先保护关系最好、且为主公的角色
					return get.attitude(player, target) * 2 + (target.isZhu ? 5 : 0);
				})
				.forResult();
			if (result.bool && result.targets?.length) {
				const target = result.targets[0];
				player.line(target, "green");
				game.log(player, "选择了", target, "为【主】");
				player.markAuto("xinghuzhu", [target]);
			}
		},
		subSkill: {
			//替代【主】成为牌的目标
			replace: {
				charlotte: true,
				trigger: { global: "useCardToTarget" },
				forced: true,
				logTarget: "target",
				filter(event, player) {
					const master = player.getStorage("xinghuzhu")[0];
					if (!master || event.target !== master || master === player) {
						return false;
					}
					//自己使用牌指定【主】、【主】以自己的牌指定自己时不代替
					if (event.player === player || event.player === event.target) {
						return false;
					}
					if (!master.isIn() || !player.isIn()) {
						return false;
					}
					//自己不能成为该牌的目标时不代替
					return lib.filter.targetEnabled(event.card, event.player, player);
				},
				async content(event, trigger, player) {
					const target = trigger.target;
					const evt = trigger.getParent();
					//父事件不是正常的用牌结算时不接管（避免异常状态下改写目标表）
					if (!evt?.targets) {
						return;
					}
					//只替换「主」这一个目标：多目标牌的其他目标不受影响
					evt.triggeredTargets2?.remove(target);
					evt.targets.remove(target);
					if (!evt.targets.includes(player)) {
						evt.targets.push(player);
					}
					game.log(player, "代替", target, "成为了", `#g${get.translation(trigger.card)}`, "的目标");
				},
			},
			//【主】阵亡或自己阵亡后清理标记
			clear: {
				charlotte: true,
				trigger: { global: "dieAfter" },
				forced: true,
				popup: false,
				filter(event, player) {
					const list = player.getStorage("xinghuzhu");
					return list.length > 0 && (event.player === player || event.player === list[0]);
				},
				async content(event, trigger, player) {
					player.unmarkAuto("xinghuzhu", player.getStorage("xinghuzhu").slice(0));
				},
			},
		},
	},
	dnmvp4b_skill1: {
		audio: 2,
		trigger: {
			global: ["cardsDiscardAfter", "loseAfter"],
			player: ["phaseBegin", "phaseEnd", "damageEnd"],
		},
		juexingji: true,
		forced: true,
		derivation: ["dnmvp4b_skill2"],
		// 角色装载时先给三枚「策」。
		init(player) {
			if (player.storage.dnmvp4b_start) {
				return;
			}
			player.storage.dnmvp4b_start = true;
			player.storage.dnmvp4b_gained = 0;
			player.storage.dnmvp4b_ce = 3;
			game.log(player, "获得了", "#g【策】", "×3（奇策）");
			try {
				player.markSkill("dnmvp4b_ce");
			} catch (error) {
				// 界面还没建好时先留数字，第一次 updateMarks 会补上标记牌。
			}
		},
		filter(event, player) {
			return !player.storage.dnmvp4b_awakened;
		},
		// 从一次事件里取出真正进入弃牌堆的牌（同一张牌只记一次）。
		async content(event, trigger, player) {
			if (player.storage.dnmvp4b_awakened) {
				return;
			}
			const name = trigger.name;
			let cards = null;
			if (name === "cardsDiscard" || name === "cardsDiscardAfter") {
				cards = typeof trigger.getd === "function" ? trigger.getd() : trigger.cards || [];
			} else if (name === "lose" || name === "loseAfter") {
				const toDiscard = trigger.position === ui.discardPile || trigger.to === ui.discardPile;
				if (toDiscard) {
					cards = typeof trigger.getd === "function" ? trigger.getd() : trigger.cards || [];
				}
			}
			let gained = Number(player.storage.dnmvp4b_gained) || 0;
			if (Array.isArray(cards)) {
				for (const card of cards) {
					if (!card || card.__dnmvp4b_counted) {
						continue;
					}
					const type = get.type(card);
					if (type !== "trick" && type !== "delay") {
						continue;
					}
					card.__dnmvp4b_counted = true;
					gained += 1;
				}
				player.storage.dnmvp4b_gained = gained;
			}
			const want = Math.min(3 + gained, 12);
			const current = player.countMark("dnmvp4b_ce");
			if (want !== current) {
				if (want > current) {
					player.addMark("dnmvp4b_ce", want - current);
				} else {
					player.removeMark("dnmvp4b_ce", current - want);
				}
				player.markSkill("dnmvp4b_ce");
			}
			game.log(player, "奇策：锦囊进弃牌堆", String(gained), "张 → 策 ×", String(want));
			if (!player.isDamaged() || player.countMark("dnmvp4b_ce") < 12) {
				return;
			}
			player.storage.dnmvp4b_awakened = true;
			// 只在这里放一次觉醒动画；skillAnimation 放在技能上会“每次触发都弹”。
			try {
				player.$skill(lib.translate["dnmvp4b_skill1"] || "奇策", true, "orange", "main");
			} catch (error) {
				// 动画失败不影响结算。
			}
			player.awakenSkill("dnmvp4b_skill1");
			await player.loseMaxHp();
			await player.addSkills("dnmvp4b_skill2");
		},
		ai: {
			fire: 0.6,
		},
	},
	dnmvp4b_skill2: {
		audio: 2,
		trigger: {
			player: "damageBegin4",
		},
		forced: true,
		filter(event, player) {
			// 双保险：只有觉醒之后才让狂澜生效；且这次伤害真的要掉血（>0）才考虑。
			if (!player.storage.dnmvp4b_awakened) {
				return false;
			}
			if (!(Number(event.num) > 0)) {
				return false;
			}
			return player.countMark("dnmvp4b_ce") >= 3;
		},
		async content(event, trigger, player) {
			game.log(player, "狂澜：弃置三个「策」，令此伤害-1");
			player.removeMark("dnmvp4b_ce", 3);
			trigger.num--;
			if (trigger.num <= 0) {
				trigger.cancel();
			}
			if (player.countMark("dnmvp4b_ce") > 0) {
				return;
			}
			if (player.isDamaged()) {
				await player.recover(player.maxHp - player.hp);
			}
			await player.draw(12);
		},
		ai: {
			fire: 0.6,
		},
		// 体力为一时锦囊牌对你无效：挂在狂澜的 subSkill 上，不会在技能栏多出一行。
		subSkill: {
			null: {
				audio: 2,
				charlotte: true,
				forced: true,
				trigger: {
					target: "useCardToBefore",
				},
				filter(event, player) {
					if (!event.card || player.hp !== 1) {
						return false;
					}
					// 只对「其他人」使用的锦囊生效：自己的无中生有之类照常结算。
					if (!event.player || event.player === player) {
						return false;
					}
					const type = get.type(event.card);
					return type === "trick" || type === "delay";
				},
				async content(event, trigger, player) {
					game.log(player, "发动了狂澜，", trigger.card, "对", player, "无效");
					trigger.cancel();
				},
			},
		},
	},
	dnmvp4b_ce: {
		nopop: true,
		mark: true,
		marktext: "策",
		intro: {
			name: "策",
			markcount: (storage) => Math.min(Number(storage) || 0, 12),
			content: "mark",
		},
	},
	mingyue_zhangliao_tuxi: {
		audio: 2,
		trigger: { player: "phaseDrawBegin1" },
		filter(event, player) {
			return (
				!event.numFixed &&
				game.hasPlayer(current => current !== player && current.hasGainableCards(player, "hej"))
			);
		},
		check(event, player) {
			return game.hasPlayer(current => current !== player && get.attitude(player, current) < 0 && current.hasGainableCards(player, "hej"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseBool(get.prompt2("mingyue_zhangliao_tuxi"))
				.set("ai", () => game.hasPlayer(current => current !== player && get.attitude(player, current) < 0 && current.hasGainableCards(player, "hej")))
				.forResult();
		},
		async content(event, trigger, player) {
			player.logSkill("mingyue_zhangliao_tuxi");
			trigger.changeToZero();
			const x = Math.max(player.hp, 2);
			const result = await player
				.chooseTarget(
					"突袭：获得至多两名其他角色区域内的牌",
					`获得至多两名其他角色区域内的共计至多${x}张牌，然后令一名未因本次获得牌的角色摸一张牌`,
					(card, player, target) => {
						return target !== player && target.hasGainableCards(player, "hej");
					}
				)
				.set("selectTarget", [1, 2])
				.set("forced", true)
				.set("ai", target => {
					const att = get.attitude(player, target);
					return -att * Math.min(x, target.countGainableCards(player, "hej"));
				})
				.forResult();
			if (!result.bool || !result.targets || !result.targets.length) {
				return;
			}
			const gainedFrom = [];
			let gained = 0;
			for (const target of result.targets) {
				const remain = x - gained;
				if (remain <= 0) {
					break;
				}
				const maxNum = Math.min(remain, target.countGainableCards(player, "hej"));
				if (maxNum <= 0) {
					continue;
				}
				const res = await player
					.choosePlayerCard(target, "hej", [1, maxNum], true)
					.set("prompt", `突袭：选择从${get.translation(target)}处获得的牌（至多${maxNum}张）`)
					.set("ai", card => get.value(card, player))
					.forResult();
				if (!res.bool || !res.cards || !res.cards.length) {
					continue;
				}
				await player.gain(res.cards, target, "giveAuto");
				gained += res.cards.length;
				gainedFrom.push(target);
			}
			const candidates = game.filterPlayer(current => !gainedFrom.includes(current));
			if (!candidates.length) {
				return;
			}
			const res2 = await player
				.chooseTarget("突袭：令一名未因本次【突袭】获得牌的角色摸一张牌", (card, player, target) => {
					return !gainedFrom.includes(target);
				})
				.set("forced", true)
				.set("ai", target => get.attitude(player, target))
				.forResult();
			if (res2.bool && res2.targets && res2.targets.length) {
				await res2.targets[0].draw();
			}
		},
		ai: { fire: 0.6 },
	},
	mingyue_zhangliao_duorui: {
		audio: 2,
		trigger: { source: "damageBegin2" },
		filter(event, player) {
			return !!event.player && event.player.isIn() && Number(event.num) > 0;
		},
		check(event, player) {
			const target = event.player;
			if (!target || !target.isIn()) {
				return false;
			}
			if (get.attitude(player, target) <= 0) {
				return false;
			}
			return target.hp <= Number(event.num || 0);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseBool(get.prompt2("mingyue_zhangliao_duorui"))
				.set("ai", () => {
					const target = trigger.player;
					if (!target || !target.isIn()) {
						return false;
					}
					if (get.attitude(player, target) <= 0) {
						return false;
					}
					return target.hp <= Number(trigger.num || 0);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			player.logSkill("mingyue_zhangliao_duorui", target);
			trigger.cancel();
			const positions = [];
			if (target.countCards("h") > 0) {
				positions.push("h");
			}
			if (target.countCards("e") > 0) {
				positions.push("e");
			}
			if (positions.length) {
				let position = positions[0];
				if (positions.length > 1) {
					const res = await target
						.chooseControl("手牌", "装备牌")
						.set("prompt", "夺锐：选择制衡手牌或装备牌")
						.set("ai", () => 0)
						.forResult();
					position = res.index === 0 ? "h" : "e";
				}
				const maxNum = target.countCards(position);
				if (maxNum > 0) {
					const res = await target
						.chooseToDiscard(
							`夺锐：制衡${position === "h" ? "手牌" : "装备牌"}`,
							position,
							[1, maxNum],
							true
						)
						.set("ai", card => 8 - get.value(card, target))
						.forResult();
					if (res.bool && res.cards && res.cards.length) {
						await target.draw(res.cards.length);
					}
				}
			}
			const reds = target.getCards("he", card => card.suit === "heart" || card.suit === "diamond");
			if (reds.length) {
				await target.discard(reds);
			}
		},
		ai: { fire: 0.6 },
	},
	mingyue_liuchen_qinwang: {
		audio: 2,
		zhuSkill: true,
		trigger: {
			player: ["chooseToRespondBefore", "chooseToUseBefore"],
		},
		filter(event, player) {
			if (event.responded) {
				return false;
			}
			if (player.storage.mingyue_liuchen_qinwang_ing) {
				return false;
			}
			if (!player.hasZhuSkill("mingyue_liuchen_qinwang")) {
				return false;
			}
			if (!player.countCards("he")) {
				return false;
			}
			if (!event.filterCard({ name: "sha", isCard: true }, player, event)) {
				return false;
			}
			return game.hasPlayer((current) => current !== player && current.group === "shu");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseBool(get.prompt("mingyue_liuchen_qinwang"), "弃置一张牌，令其他蜀势力角色选择是否替你使用或打出一张【杀】？")
				.forResult();
		},
		async content(event, trigger, player) {
			player.logSkill("mingyue_liuchen_qinwang");
			await player.chooseToDiscard("he", true).forResult();
			let current = player.next;
			while (current && current !== player) {
				let bool = false;
				if (current.group === "shu") {
					if ((current === game.me && !_status.auto) || current.isOnline() || get.attitude(current, player) > 2) {
						player.storage.mingyue_liuchen_qinwang_ing = true;
						const next = current.chooseToRespond({
							prompt: "是否替" + get.translation(player) + "使用或打出一张【杀】？",
							filterCard: get.filter({ name: "sha" }),
							ai() {
								const evt = get.event();
								return get.attitude(evt.player, evt.source) - 2;
							},
						});
						next.set("skillwarn", "替" + get.translation(player) + "使用或打出一张【杀】");
						next.autochoose = lib.filter.autoRespondSha;
						next.set("source", player);
						bool = !!(await next.forResult()).bool;
						player.storage.mingyue_liuchen_qinwang_ing = false;
					}
				}
				if (bool) {
					trigger.result = { bool: true, card: { name: "sha", isCard: true } };
					trigger.responded = true;
					trigger.animate = false;
					await current.draw();
					if (typeof current.ai.shown === "number" && current.ai.shown < 0.95) {
						current.ai.shown = Math.min(0.95, current.ai.shown + 0.3);
					}
					return;
				}
				current = current.next;
			}
		},
		ai: {
			fire: 0.6,
			respondSha: true,
			skillTagFilter(player) {
				if (player.storage.mingyue_liuchen_qinwang_ing) {
					return false;
				}
				if (!player.hasZhuSkill("mingyue_liuchen_qinwang")) {
					return false;
				}
				if (!player.countCards("he")) {
					return false;
				}
				return game.hasPlayer((current) => current !== player && current.group === "shu");
			},
		},
	},
	mingyue_liuchen_zhanjue: {
		audio: 2,
		enable: "phaseUse",
		filterCard: true,
		selectCard: -1,
		position: "h",
		viewAs: { name: "juedou" },
		filter(event, player) {
			if (player.storage.mingyue_liuchen_zhanjue_failed) {
				return false;
			}
			const hs = player.getCards("h");
			if (!hs.length) {
				return false;
			}
			if (hs.some((card) => game.checkMod(card, player, "unchanged", "cardEnabled2", player) === false)) {
				return false;
			}
			return true;
		},
		// subSkill 里的 trigger 不会被自动注册，必须靠 group 显式挂上去。
		group: ["mingyue_liuchen_zhanjue_draw", "mingyue_liuchen_zhanjue_fail", "mingyue_liuchen_zhanjue_reset"],
		subSkill: {
			draw: {
				audio: false,
				forced: true,
				popup: false,
				charlotte: true,
				trigger: { player: "useCardAfter" },
				filter(event, player) {
					return event.skill === "mingyue_liuchen_zhanjue" && !!event.card && event.card.name === "juedou";
				},
				async content(event, trigger, player) {
					await player.draw();
					const targets = trigger.targets || [];
					for (const target of targets) {
						if (target.isAlive() && target !== player) {
							await target.draw();
						}
					}
				},
			},
			fail: {
				audio: false,
				forced: true,
				popup: false,
				charlotte: true,
				trigger: { player: "damageEnd" },
				filter(event, player) {
					if (!player.isPhaseUsing()) {
						return false;
					}
					return !!(event.card && event.card.name === "juedou");
				},
				async content(event, trigger, player) {
					const count = (player.storage.mingyue_liuchen_zhanjue_count || 0) + 1;
					player.storage.mingyue_liuchen_zhanjue_count = count;
					if (count >= 2) {
						player.storage.mingyue_liuchen_zhanjue_failed = true;
						game.log(player, "的「战绝」本阶段失效");
					}
				},
			},
			reset: {
				audio: false,
				forced: true,
				popup: false,
				charlotte: true,
				trigger: { player: "phaseEnd" },
				async content(event, trigger, player) {
					player.storage.mingyue_liuchen_zhanjue_count = 0;
					delete player.storage.mingyue_liuchen_zhanjue_failed;
				},
			},
		},
		ai: {
			order: 1,
			result: { player: 1 },
		},
	},
	mingyue_liuchen_sizhi: {
		audio: 2,
		juexingji: true,
		forced: true,
		skillAnimation: true,
		animationColor: "fire",
		trigger: { player: "dying" },
		filter(event, player) {
			return !player.storage.mingyue_liuchen_sizhi_awakened;
		},
		async content(event, trigger, player) {
			player.awakenSkill("mingyue_liuchen_sizhi");
			player.storage.mingyue_liuchen_sizhi_awakened = true;
			try {
				player.$skill("死志", true, "fire", "main");
			} catch (error) {
				// 动画失败不影响结算
			}
			if (player.hp < 1) {
				await player.recover(1 - player.hp);
			}
			if (typeof player.changeHujia === "function") {
				await player.changeHujia(3);
			} else {
				player.hujia = (player.hujia || 0) + 3;
				player.update();
			}
			await player.addSkills("mingyue_liuchen_liexin");
		},
		ai: { fire: 0.6 },
	},
	mingyue_liuchen_liexin: {
		audio: 2,
		forced: true,
		locked: true,
		charlotte: true,
		trigger: { source: "damageSource" },
		mark: true,
		marktext: "烈",
		intro: {
			name: "烈心",
			markcount: (storage) => Number(storage) || 0,
			content: "mark",
		},
		init(player) {
			player.storage.mingyue_liuchen_liexin = 0;
		},
		onremove(player) {
			delete player.storage.mingyue_liuchen_liexin;
		},
		group: ["mingyue_liuchen_liexin_reset"],
		filter(event, player) {
			if (!event.player || event.player === player) {
				return false;
			}
			if (!event.card || event.card.name !== "juedou") {
				return false;
			}
			if (!(Number(event.num) > 0)) {
				return false;
			}
			return (Number(player.storage.mingyue_liuchen_liexin) || 0) < 2;
		},
		async content(event, trigger, player) {
			player.storage.mingyue_liuchen_liexin = (Number(player.storage.mingyue_liuchen_liexin) || 0) + 1;
			player.markSkill("mingyue_liuchen_liexin");
			const num = Math.max(0, player.maxHp - player.hp);
			if (num > 0) {
				await player.draw(num);
			}
		},
		subSkill: {
			reset: {
				audio: false,
				forced: true,
				popup: false,
				charlotte: true,
				trigger: { global: "roundStart" },
				async content(event, trigger, player) {
					player.storage.mingyue_liuchen_liexin = 0;
					player.unmarkSkill("mingyue_liuchen_liexin");
				},
			},
		},
		ai: { fire: 0.6 },
	},
};

export default skills;
