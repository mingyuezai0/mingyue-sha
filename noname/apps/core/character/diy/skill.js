// @ts-nocheck
import { lib, game, ui, get, ai, _status } from "noname";

/** @type { importCharacterConfig["skill"] } */
const skills = {
	//幻小无
	
	
	
	//诗笺
	
	//派对浪客
	
	
	//钟离牧
	
	
	//李密
	
	//阮籍
	
	
	//臧洪
	

	
	
	
	noname_retieji: {
		inherit: "retieji",
		mark: true,
		marktext: "<img style=width:21px src=" + lib.assetURL + "image/character/noname_machao.png>",
		intro: {
			name: "小无·铁骑",
			content: "你使用【杀】指定一名角色为目标后，可以进行一次判定并令该角色的非锁定技失效直到回合结束，除非该角色弃置一张与判定结果花色相同的牌，否则不能使用【闪】抵消此【杀】。",
		},
	},
	noname_jiang: {
		inherit: "jiang",
		mark: true,
		marktext: "<img style=width:21px src=" + lib.assetURL + "image/character/noname_sunce.png>",
		intro: {
			name: "小无·激昂",
			content: "每当你使用（指定目标后）或被使用（成为目标后）一张【决斗】或红色的【杀】时，你可以摸一张牌。",
		},
	},
	nsfuzhou_num: {
		charlotte: true,
		onremove: true,
		mod: {
			maxHandcard(player, num) {
				return num + player.storage.nsfuzhou_num;
			},
		},
		intro: {
			content(num) {
				return "手牌上限" + (num < 0 ? "" : "+") + num;
			},
		},
	},
	nsweiyuan2: { charlotte: true },
	nsweiyuan_use_backup: {},
	nsweiyuan_use: {
		enable: "phaseUse",
		charlotte: true,
		sourceSkill: "nsweiyuan",
		mod: {
			cardUsable() {
				if (_status.event.skill == "nsweiyuan_use_backup") {
					return Infinity;
				}
			},
			targetInRange() {
				if (_status.event.skill == "nsweiyuan_use_backup") {
					return true;
				}
			},
		},
		onChooseToUse(event) {
			if (game.online || event.type != "phase") {
				return;
			}
			var list = [];
			event.player.getHistory("useCard", function (evt) {
				var name = evt.card.name;
				var type = get.type(name);
				if (type != "basic" && type != "trick") {
					return;
				}
				if (name == "sha") {
					var nature = evt.card.nature;
					switch (nature) {
						case "fire":
							name = "huosha";
							break;
						case "thunder":
							name = "leisha";
							break;
						case "kami":
							name = "kamisha";
							break;
						case "ice":
							name = "icesha";
							break;
					}
				}
				list.add(type + "咕咕" + name);
			});
			event.set("nsweiyuan_list", list);
		},
		filter(event, player) {
			return player.countCards("h") > 0 && event.nsweiyuan_list && event.nsweiyuan_list.length > 0;
		},
		chooseButton: {
			dialog(event, player) {
				return ui.create.dialog("围援", [
					event.nsweiyuan_list.map(function (i) {
						return i.split("咕");
					}),
					"vcard",
				]);
			},
			filter(button, player) {
				return lib.filter.cardEnabled(
					{
						name: button.link[2],
						nature: button.link[3],
					},
					player
				);
			},
			check(button) {
				return _status.event.player.getUseValue(
					{
						name: button.link[2],
						nature: button.link[3],
					},
					false
				);
			},
			backup(links, player) {
				return {
					popname: true,
					position: "h",
					filterCard: true,
					ai1(card) {
						return 7 - get.value(card);
					},
					viewAs: {
						name: links[0][2],
						nature: links[0][3],
					},
					onuse(links, player) {
						player.removeSkill("nsweiyuan_use");
					},
				};
			},
			prompt(links, player) {
				return "将一张手牌当做" + get.translation(links[0][3] || "") + get.translation(links[0][2]) + "使用";
			},
		},
		ai: {
			order: 1,
			result: {
				player: 1,
			},
		},
	},
	nsjuxian2: {
		trigger: { player: "phaseDrawBefore" },
		forced: true,
		charlotte: true,
		sourceSkill: "nsjuxian",
		async content(event, trigger, player) {
			player.removeSkill("nsjuxian2");
			trigger.cancel();
			game.log(player, "跳过了", "#y摸牌阶段");
		},
	},
	nsliegong: {
		inherit: "xinliegong",
	},
	nsguolie2: {
		mod: {
			cardname(card, player) {
				var color = get.color(card, player);
				if (color == "red") {
					return "sha";
				}
				if (color == "black") {
					return "guohe";
				}
			},
			cardnature() {
				return false;
			},
			cardUsable() {
				return Infinity;
			},
			targetInRange() {
				return true;
			},
		},
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		sourceSkill: "nsguolie",
		filter(event, player) {
			var cards = [];
			game.getGlobalHistory("cardMove", function (evt) {
				if (evt.player == player) {
					return;
				}
				for (var i of evt.cards) {
					if (get.position(i, true) == "d") {
						cards.push(i);
					}
				}
			});
			return cards.length > 0;
		},
		async content(event, trigger, player) {
			const cards = [];
			game.getGlobalHistory("cardMove", function (evt) {
				if (evt.player == player) {
					return;
				}
				if (evt.name == "cardsDiscard" && evt.parent.name == "orderingDiscard") {
					return;
				}
				for (var i of evt.cards) {
					if (get.position(i, true) == "d") {
						cards.push(i);
					}
				}
			});
			await player.gain(cards, "gain2");
		},
	},
	nslongyue_ai: {
		mod: {
			aiOrder(player, card, num) {
				if (
					!player.getHistory("useCard").length &&
					get.type(card) == "trick" &&
					game.hasPlayer(function (current) {
						return current.hasSkill("nslongyue") && get.attitude(player, current) >= 0;
					})
				) {
					return num + 6;
				}
			},
		},
		trigger: { player: "dieAfter" },
		filter: () => {
			return !game.hasPlayer(i => i.hasSkill("nslongyue", null, null, false), true);
		},
		silent: true,
		forceDie: true,
		async content(event, trigger, player) {
			game.removeGlobalSkill("nslongyue_ai");
		},
	},
	nsxianhai_round: { charlotte: true },
	nsjiquan_mark: {
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		marktext: "威",
	},
	nsdiemou: {
		trigger: { player: "phaseUseBegin" },
		forced: true,
		filter(event, player) {
			return player.getExpansions("nsjiquan_mark").length > game.players.length;
		},
		async content(event, trigger, player) {
			const cards = player.getExpansions("nsjiquan_mark");
			player.draw(cards.length);
			player.loseMaxHp();
			player.loseToDiscardpile(cards);
			if (cards.length > 4) {
				player.turnOver();
			}
		},
		ai: {
			combo: "nsjiquan",
		},
	},
	nszhihuang: {
		available(mode) {
			return mode == "identity" || (mode == "versus" && (_status.mode == "four" || _status.mode == "guandu")) || mode == "guozhan";
		},
		group: "nszhihuang_damage",
		trigger: { global: "useCard" },
		usable: 1,
		filter(event, player) {
			return event.player == get.zhu(player) && player.getExpansions("nsjiquan_mark").length > 0 && event.cards && event.cards.filterInD().length > 0;
		},
		prompt2(event) {
			return "移去一张“威”并获得" + get.translation(event.cards.filterInD());
		},
		check(event, player) {
			if (["equip", "delay"].includes(get.type(event.card))) {
				return get.attitude(player, event.player) < 0;
			}
			return get.value(event.cards.filterInD()) > 0;
		},
		logTarget: "player",
		async content(event, trigger, player) {
			let result;

			// step 0
			const cards = player.getExpansions("nsjiquan_mark");
			if (cards.length === 1) {
				result = {
					bool: true,
					links: cards.slice(0),
				};
			} else {
				result = await player
					.chooseButton({
						createDialog: ["选择移去一张“威”", cards],
						forced: true,
					})
					.forResult();
			}

			// step 1
			if (!result.bool || !result.links?.length) {
				return;
			}
			await player.loseToDiscardpile({
				cards: result.links,
			});
			await player.gain({
				cards: trigger.cards.filterInD(),
				animate: "gain2",
				log: true,
			});
		},
		ai: {
			combo: "nsjiquan",
		},
	},
	nszhihuang_damage: {
		trigger: { source: "damageBegin1" },
		forced: true,
		sourceSkill: "nszhihuang",
		filter(event, player) {
			var zhu = get.zhu(player);
			return zhu && player.countCards("h") > zhu.countCards("h") && event.getParent().type == "card";
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
	},
	//OL神张角
	junksijun: {
		audio: "sijun",
		inherit: "sijun",
		check(event, player) {
			return ui.cardPile.childNodes.length;
		},
		async content(event, trigger, player) {
			player.removeMark("yizhao", player.countMark("yizhao"));
			const pile = Array.from(ui.cardPile.childNodes);
			if (pile.length) {
				const max = Math.pow(2, Math.min(100, pile.length));
				let bool = false,
					index,
					cards = [];
				for (let i = 0; i < max; i++) {
					let num = 0;
					index = i.toString(2);
					while (index.length < pile.length) {
						index = "0" + index;
					}
					for (var k = 0; k < index.length; k++) {
						if (index[k] == "1") {
							num += get.number(pile[k]);
						}
						if (num > 36) {
							break;
						}
					}
					if (num == 36) {
						bool = true;
						break;
					}
				}
				if (bool) {
					for (let k = 0; k < index.length; k++) {
						if (index[k] == "1") {
							cards.push(pile[k]);
						}
					}
					await player.gain(cards, "gain2");
				} else {
					let total = 0;
					for (const card of pile) {
						total += get.number(card);
						cards.push(card);
						if (total >= 36) {
							break;
						}
					}
				}
				if (cards.length) {
					await player.gain(cards, "gain2");
				}
			}
		},
	},
	//手杀削弱版许攸
	
	//削弱版段煨
	junklangmie: {
		audio: "langmie",
		trigger: { global: "phaseJieshuBegin" },
		direct: true,
		filter(event, player) {
			if (player == event.player || player.countCards("he") == 0) {
				return false;
			}
			var num = 0;
			if (
				event.player.hasHistory("sourceDamage", function (evt) {
					num += evt.num;
					return num >= 2;
				})
			) {
				return true;
			}
			var map = {};
			return event.player.hasHistory("useCard", function (i) {
				var name = get.type2(i.card, false);
				if (!map[name]) {
					map[name] = true;
					return false;
				}
				return true;
			});
		},
		async content(event, trigger, player) {
			let result;

			// step 0
			const list = [];
			let num = 0;
			const target = trigger.player;
			event.target = target;
			event.choices = [];
			const map = {};

			if (
				target.hasHistory("useCard", i => {
					const name = get.type2(i.card, false);
					if (!map[name]) {
						map[name] = true;
						return false;
					}
					return true;
				})
			) {
				list.push("弃置一张牌，然后摸两张牌");
				event.choices.push("draw");
			}

			if (
				target.hasHistory("sourceDamage", evt => {
					num += evt.num;
					return num >= 2;
				})
			) {
				list.push("弃置一张牌，对" + get.translation(target) + "造成1点伤害");
				event.choices.push("damage");
			}

			result = await player
				.chooseControl("cancel2")
				.set("choiceList", list)
				.set("ai", function () {
					const player = _status.event.player;
					const choices = _status.event.getParent().choices.slice(0);
					choices.push("cancel");
					const choicex = choices.slice(0);
					const getx = function (a) {
						switch (a) {
							case "draw":
								return 2 * get.effect(player, { name: "draw" }, player, player);
							case "damage":
								return get.damageEffect(_status.event.getParent().target, player, player);
							default:
								return 0;
						}
					};
					choices.sort(function (a, b) {
						return getx(b) - getx(a);
					});
					return choicex.indexOf(choices[0]);
				})
				.set("prompt", get.prompt("junklangmie", target))
				.forResult();

			// step 1
			if (result.control == "cancel2") {
				return;
			}

			event.choice = event.choices[result.index];
			result = await player
				.chooseToDiscard("he")
				.set("ai", card => 7 - get.value(card))
				.set("logSkill", event.choice == "draw" ? "junklangmie" : ["junklangmie", target])
				.forResult();

			// step 2
			if (result.bool) {
				if (event.choice == "draw") {
					await player.draw(2);
				} else {
					await target.damage();
				}
			}
		},
	},
	//李典光速通渠传说
	
	//2013标准包双蜀黑
	
	
	
	//十周年削弱版张让
	
	junktaoluan2: {
		trigger: { player: ["useCardAfter", "respondAfter"] },
		forced: true,
		popup: false,
		charlotte: true,
		sourceSkill: "junktaoluan",
		filter(event, player) {
			if (!game.hasPlayer(current => current != player)) {
				return false;
			}
			return event.skill == "junktaoluan_backup";
		},
		async content(event, trigger, player) {
			let result;
			result = await player
				.chooseTarget(
					true,
					(card, player, target) => {
						return target != player;
					},
					"###滔乱###令一名其他角色选择一项：1.交给你一张与你以此法使用的牌类别不同的牌；2.你失去1点体力"
				)
				.set("ai", target => {
					const player = _status.event.player;
					if (get.attitude(player, target) > 0) {
						if (get.attitude(target, player) > 0) {
							return target.countCards("h");
						}
						return target.countCards("h") / 2;
					}
					return 0;
				})
				.forResult();
			if (result?.bool && result.targets?.length) {
				const target = result.targets[0];
				player.line(target, "green");
				const type = get.type(trigger.card, "trick");
				result = await target
					.chooseCard("###滔乱###交给" + get.translation(player) + "一张不为" + get.translation(type) + "牌的牌，或令其失去1点体力且滔乱无效直到回合结束", "he", (card, player, target) => {
						return get.type(card, "trick") != _status.event.cardType;
					})
					.set("cardType", type)
					.set("ai", card => {
						if (_status.event.att) {
							return 11 - get.value(card);
						}
						return 0;
					})
					.set("att", get.attitude(target, player) > 0)
					.forResult();
				if (result?.bool && result.cards?.length) {
					await target.give(result.cards, player, "visible");
				} else {
					player.addTempSkill("junktaoluan3");
				}
			}
		},
	},
	junktaoluan3: {
		charlotte: true,
		trigger: { global: "phaseEnd" },
		forced: true,
		popup: false,
		sourceSkill: "junktaoluan",
		async content(event, trigger, player) {
			player.loseHp();
		},
	},
	junktaoluan_backup: { charlotte: true },
	nsfengli_draw: {
		trigger: {
			player: ["loseAfter", "hideShownCardsAfter"],
			global: ["gainAfter", "equipAfter", "addJudgeAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		direct: true,
		charlotte: true,
		sourceSkill: "nsfengli",
		filter(event, player, name) {
			if (event.name == "hideShownCards") {
				const hs = player.countCards("h");
				return game.hasPlayer(current => current.countCards("h") < hs);
			}
			var num = 0;
			var evt = event.getl(player);
			if (!evt || !evt.gaintag_map) {
				return false;
			}
			var bool = false;
			for (var i in evt.gaintag_map) {
				if (evt.gaintag_map[i].some(tag => tag.indexOf("visible_") == 0)) {
					num++;
				}
			}
			if (event.getg) {
				if (event.name == "gain") {
					if (event.getlx === false && event.gaintag.some(tag => tag.indexOf("visible_") == 0)) {
						num -= event.cards.length;
					}
				} else {
					player.checkHistory("gain", function (evt) {
						if (evt.parent == event && evt.gaintag.some(tag => tag.indexOf("visible_") == 0)) {
							num -= evt.cards.length;
						}
					});
				}
			}
			if (num > 0) {
				const hs = player.countCards("h");
				return game.hasPlayer(current => current.countCards("h") < hs);
			}
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget({
					prompt: "奉礼：是否令一名手牌数小于你的其他角色摸一张牌？",
					filterTarget(card, player, target) {
						return target !== player && target.countCards("h") < player.countCards("h");
					},
					ai(target) {
						const player = get.player();
						let att = get.attitude(player, target) / Math.sqrt(1 + target.countCards("h"));
						if (target.hasSkillTag("nogain")) {
							att /= 10;
						}
						return att;
					},
				})
				.forResult();

			if (result.bool && result.targets?.length) {
				const target = result.targets[0];
				player.logSkill("nsfengli", target);
				await target.draw();
			}
		},
	},
	nsfengli_clear: {
		trigger: { player: "phaseBegin" },
		forced: true,
		sourceSkill: "nsfengli",
		filter(event, player) {
			return player.hasSkill("nsfengli2");
		},
		async content(event, trigger, player) {
			const cards = player.getShownCards();
			if (cards.length > 0) {
				player.hideShownCards(cards);
			}
			player.removeSkill("nsfengli2");
		},
	},
	nsfengli2: {
		onremove(player) {
			player.removeGaintag("nsfengli2");
			game.countPlayer(function (current) {
				if (current.storage.nsfengli_use == player) {
					current.removeSkill("nsfengli_use");
				}
			});
		},
	},
	nsfengli_use: {
		hiddenCard(player, name) {
			if (player == _status.currentPhase) {
				return false;
			}
			var target = player.storage.nsfengli_use;
			var cards = target.getShownCards();
			for (var i of cards) {
				if (get.name(i, target) == name) {
					return true;
				}
			}
			return false;
		},
		enable: ["chooseToUse", "chooseToRespond"],
		charlotte: true,
		onremove: true,
		sourceSkill: "nsfengli",
		filter(event, player) {
			if (player == _status.currentPhase) {
				return false;
			}
			var target = player.storage.nsfengli_use;
			var cards = target.getShownCards();
			for (var i of cards) {
				if (
					event.filterCard(
						{
							name: get.name(i, target),
							nature: get.nature(i, target),
							isCard: true,
						},
						player,
						event
					)
				) {
					return true;
				}
			}
			return false;
		},
		chooseButton: {
			dialog(event, player) {
				var target = player.storage.nsfengli_use;
				var cards = target.getShownCards();
				return ui.create.dialog("奉礼", cards);
			},
			filter(button, player) {
				var evt = _status.event.getParent();
				var target = player.storage.nsfengli_use;
				return evt.filterCard(
					{
						name: get.name(button.link, target),
						nature: get.nature(button.link, target),
						isCard: true,
					},
					player,
					evt
				);
			},
			check(button) {
				var player = _status.event.player;
				var evt = _status.event.getParent();
				if (evt.dying) {
					return get.attitude(player, evt.dying);
				}
				return 1;
			},
			backup(links, player) {
				var target = player.storage.nsfengli_use;
				return {
					viewAs: {
						name: get.name(links[0], target),
						nature: get.nature(links[0], target),
						isCard: true,
					},
					card: links[0],
					filterCard: () => false,
					selectCard: -1,
					log: false,
					async precontent(event, trigger, player) {
						const card = lib.skill.nsfengli_use_backup.card;
						const target = player.storage.nsfengli_use;
						event.target = target;
						player.logSkill("nsfengli", target);
						await player.showCards(card, get.translation(player) + "发动了【奉礼】");
						await target.hideShownCards(card);
					},
				};
			},
			ai: {
				respondSha: true,
				respondhan: true,
				skillTagFilter(player, tag) {
					var name = "s" + tag.slice("respondS".length);
					return lib.skill.nsfengli_use.hiddenCard(player, name);
				},
			},
		},
		ai: {
			order: 8,
			result: { player: 1 },
		},
	},
	ns_chuanshu2: {
		audio: ["songwei", 2],
		mark: "character",
		intro: {
			content: "当你造成或受到一次伤害后，$摸一张牌",
		},
		nopop: true,
		trigger: {
			source: "damageEnd",
			player: "damageEnd",
		},
		forced: true,
		popup: false,
		sourceSkill: "ns_chuanshu",
		filter(event, player) {
			return player.storage.ns_chuanshu2 && player.storage.ns_chuanshu2.isIn() && event.num > 0;
		},
		async content(event, trigger, player) {
			await game.delayx();
			const target = player.storage.ns_chuanshu2;
			player.line(target, "green");
			await target.draw();
			await game.delay();
		},
		onremove: true,
		group: "ns_chuanshu3",
	},
	ns_chuanshu3: {
		audio: 1,
		trigger: {
			player: "dieBegin",
		},
		silent: true,
		onremove: true,
		sourceSkill: "ns_chuanshu",
		filter(event, player) {
			return player.storage.ns_chuanshu2 && player.storage.ns_chuanshu2.isIn();
		},
		async content(event, trigger, player) {
			await game.delayx();
			const target = player.storage.ns_chuanshu2;
			player.line(target, "green");
			target.restoreSkill("ns_chuanshu");
			target.update();
		},
		forced: true,
		popup: false,
	},
	nsfuhuo2: {
		trigger: { player: ["respondAfter", "useCardAfter"] },
		forced: true,
		priority: 10,
		mark: "card",
		popup: false,
		sourceSkill: "nsfuhuo",
		filter(event, player) {
			return event.card && event.card.name == "shan" && player.storage.nsfuhuo3 && player.storage.nsfuhuo3.isIn();
		},
		async content(event, trigger, player) {
			let result;

			// step 0
			const source = player.storage.nsfuhuo3;
			source.logSkill("nsfuhuo", player);
			result = await player
				.judge({
					judge(card) {
						const suit = get.suit(card);
						if (suit == "heart" || suit == "diamond") {
							return -1;
						}
						return 0;
					},
				})
				.forResult();

			// step 1
			if (result.suit == "diamond") {
				await player.damage("fire", source);
				if (player.countCards("h")) {
					await player.randomDiscard("h");
				}
			} else if (result.suit == "heart") {
				await player.damage("fire", 2, source);
			}
		},
		intro: {
			content: "card",
		},
		onremove(player) {
			player.storage.nsfuhuo2.discard();
			delete player.storage.nsfuhuo2;
			delete player.storage.nsfuhuo3;
		},
		ai: {
			noShan: true,
		},
	},
	nscangxi2: {
		trigger: { player: "phaseDiscardEnd" },
		sourceSkill: "nscangxi",
		filter(event, player) {
			if (!event.cards || event.cards.length <= 1) {
				return false;
			}
			if (player.group != "wu") {
				return false;
			}
			return game.hasPlayer(function (target) {
				return player != target && target.hasZhuSkill("nscangxi", player);
			});
		},
		direct: true,
		async content(event, trigger, player) {
			const list = game
				.filterPlayer(current => {
					return current != player && current.hasZhuSkill("nscangxi", player);
				})
				.sortBySeat();

			while (list.length) {
				const current = list.shift();
				let result = await player
					.chooseBool(get.prompt("nscangxi", current))
					.set("choice", get.attitude(player, current) > 0)
					.forResult();

				if (!result.bool) {
					continue;
				}

				player.logSkill("nscangxi", current);
				result = await player
					.judge(card => {
						return get.event().att * (get.color(card) == "black" ? 1 : 0);
					})
					.set("att", get.sgnAttitude(player, current))
					.forResult();

				if (result.color != "black") {
					continue;
				}

				const name = get.translation(current.name);
				let att = 0;
				if (current.needsToDiscard()) {
					att = 1;
				}

				result = await player
					.chooseControlList(["令" + name + "摸一张牌展示", "令" + name + "手牌上永久+1", "弃置一张牌并令" + name + "获得一张本回合进入弃牌堆的牌"], () => {
						return _status.event.att;
					})
					.set("att", att)
					.forResult();

				if (result.index == 0) {
					await current.draw("visible");
					continue;
				}

				if (result.index == 1) {
					if (typeof current.storage.nscangxi != "number") {
						current.storage.nscangxi = 0;
					}
					current.storage.nscangxi++;
					current.syncStorage("nscangxi");
					current.markSkill("nscangxi");
					continue;
				}

				if (result.index == 2) {
					result = await player.chooseToDiscard(true, "he").forResult();
					if (!result.bool) {
						continue;
					}

					const discarded = _status.discarded;
					if (!discarded.length) {
						continue;
					}

					result = await current
						.chooseCardButton("选择一张获得之", discarded, true)
						.set("ai", button => {
							return get.value(button.link);
						})
						.forResult();

					if (result.bool && result.links && result.links.length) {
						await current.gain(result.links, "gain2");
					}
				}
			}
		},
	},
	tiangong: {
		group: ["tiangong2"],
		trigger: { player: "damageBefore" },
		filter(event) {
			if (event.nature == "thunder") {
				return true;
			}
		},
		forced: true,
		async content(event, trigger, player) {
			trigger.cancel();
		},
		ai: {
			effect: {
				target(card, player, target, current) {
					if (card.name == "tiesuo") {
						return 0.1;
					}
					if (get.tag(card, "thunderDamage")) {
						return "zeroplayertarget";
					}
				},
			},
			threaten: 0.5,
		},
	},
	tiangong2: {
		trigger: { source: "damageAfter" },
		sourceSkill: "tiangong",
		filter(event) {
			if (event.nature == "thunder") {
				return true;
			}
		},
		forced: true,
		popup: false,
		priority: 1,
		async content(event, trigger, player) {
			player.draw();
		},
	},
	//比原版更令人难以吐槽的神孙权
	junkyuheng: {
		audio: "yuheng",
		trigger: { player: "phaseBegin" },
		forced: true,
		keepSkill: true,
		filter(event, player) {
			return player.hasCard(function (card) {
				return lib.filter.cardDiscardable(card, player, "junkyuheng");
			}, "he");
		},
		async content(event, trigger, player) {
			let result;

			const suits = new Set();
			for (const card of player.iterableGetCards("he")) {
				const suit = get.suit(card, player);
				suits.add(suit);
			}
			const num = suits.size;

			result = await player
				.chooseToDiscard({
					forced: true,
					position: "he",
					complexCard: true,
					selectCard: [1, num],
					filterCard(card, player) {
						if (!ui.selected.cards.length) {
							return true;
						}
						const suit = get.suit(card, player);
						for (const selectedCard of ui.selected.cards) {
							if (get.suit(selectedCard, player) == suit) {
								return false;
							}
						}
						return true;
					},
					ai(card) {
						if (!player.hasValueTarget(card)) {
							return 5;
						}
						return 5 - get.value(card);
					},
				})
				.forResult();

			if (result.bool) {
				const skills = lib.skill.junkyuheng.derivation.randomGets(result.cards.length);
				await player.addAdditionalSkills("junkyuheng", skills, true);
			}
		},
		group: "junkyuheng_remove",
		derivation: ["olbingyi", "shenxing", "xiashu", "old_anxu", "rezhiheng", "xinanguo", "lanjiang", "xinfu_guanwei", "dimeng", "xindiaodu", "xingxue", "jiexun", "olhongyuan", "xinfu_youdi", "bizheng"],
		subSkill: {
			remove: {
				audio: "yuheng",
				trigger: { player: "phaseEnd" },
				forced: true,
				filter(event, player) {
					return player.additionalSkills.junkyuheng && player.additionalSkills.junkyuheng.length > 0;
				},
				async content(event, trigger, player) {
					const skillslength = player.additionalSkills.junkyuheng.length;
					await player.removeAdditionalSkills("junkyuheng");
					await player.draw(skillslength);
				},
			},
		},
	},
	junkdili: {
		audio: "dili",
		trigger: { player: "changeSkillsAfter" },
		forced: true,
		juexingji: true,
		skillAnimation: true,
		animationColor: "wood",
		filter(event, player) {
			if (!event.addSkill.length) {
				return false;
			}
			var skills = player.getSkills(null, false, false).filter(function (i) {
				var info = get.info(i);
				return info && !info.charlotte;
			});
			return skills.length > player.maxHp;
		},
		async content(event, trigger, player) {
			let result;

			player.awakenSkill(event.name);
			await player.loseMaxHp();

			const skills = player.getSkills(null, false, false).filter(skill => {
				if (skill === "junkdili") {
					return false;
				}
				const info = get.info(skill);
				return info && !info.charlotte;
			});

			result = await player
				.chooseButton(["请选择失去任意个技能", [skills, "skill"]])
				.set("forced", true)
				.set("selectButton", [1, skills.length])
				.set("skills", skills)
				.set("ai", button => {
					const skill = button.link;
					const skillList = _status.event.skills.slice(0);
					skillList.removeArray(["xinanguo", "lanjiang", "rezhiheng", "junkyuheng"]);

					switch (ui.selected.buttons.length) {
						case 0: {
							if (skillList.includes(skill)) {
								return 2;
							}
							if (skill === "junkyuheng") {
								return 1;
							}
							return Math.random();
						}
						case 1: {
							if (skillList.length < 2) {
								return 0;
							}
							if (skillList.includes(skill)) {
								return 2;
							}
							if (skill === "junkyuheng") {
								return 1;
							}
							return 0;
						}
						case 2: {
							if (skillList.includes(skill)) {
								return 2;
							}
							if (skill === "junkyuheng") {
								return 1;
							}
							return 0;
						}
						default: {
							return 0;
						}
					}
				})
				.forResult();

			let removeCount = skills.length;
			if (result.bool) {
				const removedSkills = result.links.slice(0);
				removeCount = removedSkills.length;
				await player.removeSkills(removedSkills);
			}

			const derivation = lib.skill.junkdili.derivation;
			const list = derivation.slice(0, Math.min(removeCount, derivation.length));
			await player.addSkills(list);
		},
		ai: {
			combo: "junkyuheng",
		},
		derivation: ["junkshengzhi", "junkquandao", "junkchigang"],
	},
	junkshengzhi: {
		audio: "dili_shengzhi",
		trigger: { player: ["logSkill", "useSkillAfter"] },
		forced: true,
		filter(event, player) {
			if (event.type != "player") {
				return false;
			}
			var skill = get.sourceSkillFor(event);
			if (get.is.locked(skill)) {
				return false;
			}
			var info = get.info(skill);
			return !info.charlotte;
		},
		async content(event, trigger, player) {
			player.addTempSkill("junkshengzhi_effect");
		},
		subSkill: {
			effect: {
				mod: {
					cardUsable: () => Infinity,
					targetInRange: () => true,
				},
				trigger: { player: "useCard1" },
				forced: true,
				charlotte: true,
				popup: false,
				firstDo: true,
				async content(event, trigger, player) {
					player.removeSkill(event.name);
					if (trigger.addCount !== false) {
						trigger.addCount = false;
						const stat = player.getStat().card;
						const name = trigger.card.name;
						if (typeof stat[name] == "number") {
							stat[name]--;
						}
					}
				},
				mark: true,
				intro: { content: "使用下一张牌无距离和次数限制" },
			},
		},
	},
	junkquandao: {
		audio: "dili_quandao",
		trigger: { player: "useCard" },
		forced: true,
		filter(event, player) {
			return event.card.name == "sha" || get.type(event.card, null, false) == "trick";
		},
		async content(event, trigger, player) {
			const cards1 = player.getCards("h", card => get.name(card) === "sha"),
				cards2 = player.getCards("h", card => get.type(card) === "trick");
			if (cards1.length !== cards2.length) {
				const num = cards1.length - cards2.length,
					cards = num > 0 ? cards1 : cards2;
				let i = 0;
				cards.forEach(card => {
					if (i < Math.abs(num) && lib.filter.cardDiscardable(card, player, "junkquandao")) {
						i++;
					}
				});
				if (i > 0) {
					await player.chooseToDiscard(i, true, `权道：请弃置${get.cnNumber(i)}张${num > 0 ? "杀" : "普通锦囊牌"}`, num > 0 ? card => get.name(card) === "sha" : card => get.type(card) === "trick");
				}
			}
			await player.draw();
		},
	},
	junkchigang: {
		audio: "dili_chigang",
		trigger: { player: "phaseChange" },
		forced: true,
		zhuanhuanji: true,
		mark: true,
		marktext: "☯",
		filter(event, player) {
			return event.phaseList[event.num].indexOf("phaseJudge") != -1;
		},
		async content(event, trigger, player) {
			player.changeZhuanhuanji(event.name);
			let phase = player.storage.junkchigang ? "phaseDraw" : "phaseUse";
			trigger.phaseList[trigger.num] = `${phase}|${event.name}`;
			game.delayx();
		},
		ai: {
			effect: {
				target(card, player, target) {
					if (get.type(card) == "delay") {
						return "zeroplayertarget";
					}
				},
			},
		},
		intro: {
			content(storage) {
				return "转换技，锁定技。判定阶段开始前，你取消此阶段。然后你获得一个额外的" + (storage ? "出牌阶段" : "摸牌阶段") + "。";
			},
		},
	}
};

export default skills;
