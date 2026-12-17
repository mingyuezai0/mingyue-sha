import { lib, game, ui, get, ai, _status } from "noname";

/** @type { importCharacterConfig["skill"] } */
const skills = {
	// 唐棠：by weiqiaocode
	zexing: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		position: "he",
		selectCard: 1,
		filterCard: true,
		discard: false,
		lose: false,
		delay: false,
		filter(event, player) {
			return player.countCards("he") > 0 && game.hasPlayer(target => lib.skill.zexing.filterTarget(null, player, target));
		},
		filterTarget(card, player, target) {
			return target !== player && target.isIn() && !player.getStorage("zexing_refused").includes(target);
		},
		gainable(player, target, suit) {
			return target.getCards("h", card => get.suit(card, target) !== suit && lib.filter.canBeGained(card, player, target));
		},
		attitudeWeight(viewer, target) {
			return viewer === target ? 1 : Math.max(-1, Math.min(1, get.attitude(viewer, target) / 5));
		},
		pickValue(source, target, card) {
			const relation = lib.skill.zexing.attitudeWeight(source, target);
			return get.value(card, source) - relation * get.value(card, target) * 0.6;
		},
		async content(event, trigger, player) {
			let shown = event.cards[0],
				target = event.target;
			while (player.isIn() && target?.isIn()) {
				if (get.owner(shown) !== player || !["h", "e"].includes(get.position(shown))) break;
				const suit = get.suit(shown, player);
				await player.showCards([shown], "择行");
				if (!player.isIn() || !target.isIn()) break;
				const canExchange = lib.skill.zexing.gainable(player, target, suit).length >= 2;
				const choice = await target
					.chooseButton(
						[
							"择行：请选择一项",
							[
								[
									["exchange", "其观看你的手牌并获得两张与展示牌花色不同的牌，然后你获得展示牌"],
									["loseHp", "失去1点体力，其可沿用展示牌重新选择其他角色"],
								],
								"textbutton",
							],
						],
						true
					)
					.set("canExchange", canExchange)
					.set("zexingSource", player)
					.set("zexingShown", shown)
					.set("zexingSuit", suit)
					.set("filterButton", button => button.link !== "exchange" || get.event().canExchange)
					.set("ai", button => {
						const evt = get.event();
						const target = get.player();
						const source = evt.zexingSource;
						const shown = evt.zexingShown;
						const skill = lib.skill.zexing;
						const cards = skill.gainable(source, target, evt.zexingSuit);
						let value;
						if (button.link === "exchange") {
							if (cards.length < 2) return 0;
							const picked = cards
								.slice()
								.sort((a, b) => skill.pickValue(source, target, b) - skill.pickValue(source, target, a))
								.slice(0, 2);
							const loss = picked.reduce((sum, card) => sum + get.value(card, target), 0);
							const sourceGain = picked.reduce((sum, card) => sum + get.value(card, source), 0) - get.value(shown, source);
							let zhiyiValue = 0;
							if (source.hasSkill("ttzhiyi") && (source.getStat("triggerSkill").ttzhiyi || 0) < 1) {
								const colors = [...new Set(picked.map(card => get.color(card, false)).filter(color => ["red", "black"].includes(color)))];
								const shownColor = get.color(shown, source);
								const shownInHand = get.position(shown) === "h";
								// 展示牌仍在手中时，其他未知手牌仅按数量估计颜色匹配率。
								const unknown = Math.max(0, source.countCards("h") - (shownInHand ? 1 : 0));
								const first = shownInHand && colors.includes(shownColor) ? 1 : colors.length === 2 ? (unknown > 0 ? 1 : 0) : colors.length === 1 ? 1 - Math.pow(0.5, unknown) : 0;
								const second = ["red", "black"].includes(shownColor) ? (colors.includes(shownColor) ? 1 : 1 - Math.pow(0.5, unknown)) : 0;
								const probability = first + (1 - first) * second;
								let best = null,
									bestEffect = 0;
								for (const current of game.filterPlayer()) {
									const effect = get.effect(current, { name: "draw" }, source, source);
									if (effect > bestEffect) {
										bestEffect = effect;
										best = current;
									}
								}
								zhiyiValue = best ? probability * 4 * skill.attitudeWeight(target, best) : 0;
							}
							value = get.value(shown, target) - loss + 0.6 * skill.attitudeWeight(target, source) * sourceGain + zhiyiValue;
						} else {
							const hpCost = target.hp <= 1 ? 100 : target.hp === 2 ? 16 : target.hp === 3 ? 9 : 6;
							const effect = get.effect(target, { name: "losehp" }, target, target);
							// 仅评估失去体力，不将受伤触发的卖血收益计入。
							value = effect === 0 ? 0 : effect > 0 ? Math.min(8, effect) : -hpCost;
							if (target.hp <= 1) value = Math.min(value, -hpCost);
							if (source.countCards("he") > 0) {
								const options = game
									.filterPlayer()
									.filter(current => current !== target && skill.filterTarget(null, source, current))
									.map(current => {
										// 后续角色仅使用公开体力和手牌数量进行估计。
										const hpRisk = current.hp <= 1 ? 18 : current.hp === 2 ? 10 : 6;
										const harm = current.countCards("h") < 2 ? hpRisk : Math.min(hpRisk, 6);
										return {
											sourceValue: -skill.attitudeWeight(source, current) * harm,
											viewerValue: -skill.attitudeWeight(target, current) * harm,
										};
									})
									.filter(option => option.sourceValue > 0)
									.sort((a, b) => b.sourceValue - a.sourceValue);
								// 后续两名候选目标分别赋予 0.65 和 0.2 权重。
								value += Math.max(-12, Math.min(12, (options[0]?.viewerValue || 0) * 0.65 + (options[1]?.viewerValue || 0) * 0.2));
							}
						}
						return 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, value)) / 8));
					})
					.forResult();
				if (!choice.bool) break;
				// 记录本回合已选择的目标，两个选项均计入。
				player.addTempSkill("zexing_refused", "phaseAfter");
				player.markAuto("zexing_refused", [target]);
				if (choice.links[0] === "exchange") {
					const allowed = lib.skill.zexing.gainable(player, target, suit);
					const result = await player
						.chooseButton(["择行：观看其手牌，选择两张牌获得", target.getCards("h")], 2, true)
						.set("allowed", allowed)
						.set("zexingSource", player)
						.set("zexingTarget", target)
						.set("filterButton", button => get.event().allowed.includes(button.link))
						.set("ai", button => {
							const evt = get.event();
							return 30 + lib.skill.zexing.pickValue(evt.zexingSource, evt.zexingTarget, button.link);
						})
						.forResult();
					if (result.bool) {
						// 等待获得牌及知意结算完毕，再交出展示牌。
						await player.gain(result.links, target, "giveAuto");
						if (player.isIn() && target.isIn() && get.owner(shown) === player && ["h", "e"].includes(get.position(shown))) {
							await player.give(shown, target);
						}
					}
					break;
				}
				await target.loseHp();
				if (!player.isIn() || !lib.skill.zexing.filter(event, player)) break;
				if (get.owner(shown) !== player || !["h", "e"].includes(get.position(shown))) break;
				// 选项二沿用最初展示的牌，仅重新选择目标。
				const next = await player
					.chooseTarget("择行：沿用展示牌，可重新选择一名其他角色", lib.skill.zexing.filterTarget)
					.set("ai", target => -get.attitude(get.player(), target))
					.forResult();
				if (!next.bool) break;
				target = next.targets[0];
			}
		},
		check: card => 6 - get.value(card),
		ai: { order: 7, result: { target: -1 } },
		subSkill: {
			refused: { charlotte: true, onremove: true },
		},
	},
	ttzhiyi: {
		audio: 2,
		trigger: { global: ["gainAfter", "loseAsyncAfter"] },
		usable: 1,
		filter(event, player) {
			// 多人获得事件由 loseAsync 汇总，避免其子 gain 事件重复触发。
			if (event.name === "gain" && event.getParent().name === "loseAsync") return false;
			const own = event.getg(player) || [];
			const lost = event.getl(player)?.cards2 || [];
			const cards = own.slice();
			for (const target of game.filterPlayer()) {
				if (target === player) continue;
				for (const card of event.getg(target) || []) {
					if (lost.includes(card) && !cards.includes(card)) cards.push(card);
				}
			}
			const colors = cards.map(card => get.color(card, false)).filter(color => color === "red" || color === "black");
			return colors.length > 0 && player.hasCard(card => !cards.includes(card) && colors.includes(get.color(card, player)), "h");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt("ttzhiyi"), "令一名角色摸一张牌", (card, player, target) => target.isIn())
				.set("ai", target => get.effect(target, { name: "draw" }, get.player(), get.player()))
				.forResult();
		},
		async content(event, trigger, player) {
			if (event.targets[0].isIn()) await event.targets[0].draw();
		},
	},
	// OL孙寒华 by WeiqiaoCode
	ol_cailian_skill: {
		equipSkill: true,
		forced: true,
		trigger: {
			source: "damageBegin1",
			global: "recoverBegin",
		},
		filter(event, player) {
			if (event.name === "damage") {
				return !player.getRoundHistory("sourceDamage", evt => evt.num > 0).length;
			}
			return event.source === player && event.num > 0 && game.getRoundHistory("everything", evt => evt.name === "recover" && evt.source === player && evt.num > 0)[0] === event;
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
		mod: {
			ignoredHandcard(card, player) {
				const cailian = player.getCards("e", cardx => cardx.name === "ol_cailian")[0];
				if (!cailian) return;
				const suit = get.suit(cailian, player);
				if (lib.suit.includes(suit) && get.suit(card, player) === suit) return true;
			},
			cardDiscardable(card, player, name) {
				if (name !== "phaseDiscard") return;
				const cailian = player.getCards("e", cardx => cardx.name === "ol_cailian")[0];
				if (!cailian) return;
				const suit = get.suit(cailian, player);
				if (lib.suit.includes(suit) && get.suit(card, player) === suit) return false;
			},
		},
	},
	
	
	oldangmo: {
		charlotte: true,
		forced: true,
		trigger: { player: "useCard2" },
		filter(event, player) {
			return event.targets?.length === 1 && get.tag(event.card, "damage");
		},
		async content(event, trigger, player) {
			const targets = game.filterPlayer(target => !trigger.targets.includes(target) && lib.filter.targetEnabled2(trigger.card, player, target) && lib.filter.targetInRange(trigger.card, player, target));
			const canAdd = targets.length > 0;
			let doubleEffect = trigger.targets.reduce((sum, target) => sum + get.effect(target, trigger.card, player, player), 0);
			// norepeat 仅用于 AI 保守估值，不限制玩家重复结算。后续结算的收益可能因耗牌等因素降低。
			if (doubleEffect > 0 && get.tag(trigger.card, "norepeat")) doubleEffect *= 0.5;
			const addEffect = targets.reduce((best, target) => Math.max(best, get.effect(target, trigger.card, player, player)), -Infinity);
			const choices = [
				["double", "此牌额外结算一次"],
				["add", "此牌的目标数+1"],
			];
			const result = await player
				.chooseButton({ createDialog: ["荡魔：请选择一项", [choices, "textbutton"]], forced: true })
				.set("filterButton", button => button.link !== "add" || get.event().canAdd)
				.set("canAdd", canAdd)
				.set("choiceScores", { double: doubleEffect, add: addEffect })
				.set("ai", button => get.event().choiceScores[button.link])
				.forResult();
			if (result.links[0] === "double") {
				trigger.effectCount++;
				game.log(trigger.card, "额外结算一次");
				return;
			}
			const targetResult = await player
				.chooseTarget({
					prompt: "荡魔：为此牌增加一个目标",
					forced: true,
					filterTarget: (card, player, target) => {
						const evt = get.event().getTrigger();
						return !evt.targets.includes(target) && lib.filter.targetEnabled2(evt.card, player, target) && lib.filter.targetInRange(evt.card, player, target);
					},
				})
				.set("ai", target => get.effect(target, get.event().getTrigger().card, get.player(), get.player()))
				.forResult();
			if (targetResult.bool) {
				trigger.targets.add(targetResult.targets[0]);
				player.line(targetResult.targets[0]);
				game.log(targetResult.targets[0], "成为了", trigger.card, "的额外目标");
			}
		},
	},
	oljihui: {
		charlotte: true,
		forced: true,
		trigger: { global: "recoverAfter" },
		filter(event) {
			return game.getGlobalHistory("everything", evt => evt.name === "recover")[0] === event;
		},
		async content(event, trigger, player) {
			await player.draw();
		},
		group: "oljihui_tao",
		subSkill: {
			tao: {
				charlotte: true,
				forced: true,
				round: 1,
				trigger: {
					player: "loseAfter",
					global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				filter(event, player) {
					const lose = event.getl(player);
					return lose?.cards2?.length > player.getHp();
				},
				async content(event, trigger, player) {
					const tao = get.cardPile2(card => card.name === "tao");
					if (tao) await player.gain(tao, "gain2");
				},
			},
		},
	},
	olxiaju: {
		charlotte: true,
		forced: true,
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		filter(event, player) {
			const lose = event.getl(player);
			if (!lose?.cards2?.length) return false;
			const firstLose = player.getHistory("lose", evt => evt.cards2?.length)[0];
			return firstLose === event || firstLose?.getParent() === event;
		},
		async content(event, trigger, player) {
			const owned = player
				.getCards("hej")
				.map(card => get.suit(card, player))
				.filter(suit => lib.suit.includes(suit))
				.toUniqued();
			const missing = lib.suit.filter(suit => !owned.includes(suit));
			const charged = !!player.storage.olxiaju;
			const count = charged ? 2 : 1;
			const cards = [];
			for (let i = 0; i < count; i++) {
				const card = get.cardPile2(cardx => missing.includes(get.suit(cardx, false)) && !cards.includes(cardx));
				if (card) cards.push(card);
			}
			if (cards.length) {
				if (charged) {
					delete player.storage.olxiaju;
					player.unmarkSkill("olxiaju");
				}
				await player.gain(cards, "gain2");
			}
			const suits = player
				.getCards("hej")
				.map(card => get.suit(card, player))
				.filter(suit => lib.suit.includes(suit))
				.toUniqued();
			if (cards.length && missing.length && lib.suit.every(suit => suits.includes(suit))) {
				player.storage.olxiaju = true;
				player.markSkill("olxiaju");
			}
		},
		intro: {
			content: "下次发动〖霞举〗时获得两张牌",
		},
	},
	//OL许劭
	
	
	//王皑（春丽来咯）
	qinmian: {
		audio: 2,
		trigger: { player: ["phaseZhunbeiBegin", "damageEnd"] },
		getIndex: event => (event.name == "damage" ? event.num : 1),
		check: () => true,
		frequent: true,
		async content(event, trigger, player) {
			await player.draw({
				num: 1,
				gaintag: [event.name],
			});
		},
		group: "qinmian_damage",
		subSkill: {
			damage: {
				audio: "qinmian",
				trigger: { global: "phaseEnd" },
				filter(event, player) {
					return player.hasCards("h", card => card.hasGaintag("qinmian"));
				},
				logTarget: () => _status.currentPhase,
				isAllQinmian(player) {
					return !player.hasCards("h", card => !card.hasGaintag("qinmian"));
				},
				prompt2(event, player) {
					const target = _status.currentPhase;
					const num = get.info("qinmian_damage").isAllQinmian(player) ? player.countCards("h") : 1;
					return `将所有“勤励”牌置入弃牌堆，然后对${get.translation(target)}造成${num}点伤害`;
				},
				check(event, player) {
					const target = _status.currentPhase;
					const cards = player.getCards("h", card => card.hasGaintag("qinmian"));
					const bool = get.info("qinmian_damage").isAllQinmian(player);
					const eff = get.damageEffect(target, player, player);
					if (eff > 0) {
						if (bool) {
							return true;
						}
						if (get.value(cards) < 7) {
							return true;
						}
					}
					return false;
				},
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					const cards = player.getCards("h", card => card.hasGaintag("qinmian"));
					const bool = get.info("qinmian_damage").isAllQinmian(player);
					await player.loseToDiscardpile({ cards });
					await target.damage({ num: bool ? cards.length : 1 });
				},
			},
		},
	},
	// 推箱子裴秀
	
	
	
	// 地图
	// 并州
	pxbingzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxbingzhou") && player.hasUseTarget({ name: "juedou", isCard: true });
		},
		direct: true,
		async content(event, trigger, player) {
			await player.chooseUseTarget(get.prompt2(event.name), { name: "juedou", isCard: true }).set("logSkill", event.name);
		},
	},
	// 雁门
	pxyanmen: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxyanmen");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			const card = get.cardPile2(card => get.subtypes(card).includes("equip4"));
			if (card) {
				cards.push(card);
			}
			const card2 = get.cardPile2(card => get.subtypes(card).includes("equip1"));
			if (card2) {
				cards.push(card2);
			}
			if (cards.length) {
				await player.gain({ cards, animate: "draw" });
			}
		},
	},
	// 九原
	pxjiuyuan: {
		audio: 2,
		trigger: { player: "useCard2" },
		filter(event, player) {
			return (
				event.card?.name == "sha" &&
				game.hasPlayer(target => {
					return target != player && !event.targets.includes(target) && lib.filter.targetEnabled2(event.card, player, target) && lib.filter.targetInRange(event.card, player, target);
				})
			);
		},
		async cost(event, trigger, player) {
			const targets = game.filterPlayer(target => {
				return target != player && !trigger.targets.includes(target) && lib.filter.targetEnabled2(trigger.card, player, target) && lib.filter.targetInRange(trigger.card, player, target);
			});
			event.result = await player
				.chooseTarget({
					prompt: get.prompt(event.skill),
					prompt2: `为${get.translation(trigger.card)}添加任意个目标`,
					selectTarget: [1, Infinity],
					filterTarget(card, player, target) {
						return get.event().targets.includes(target);
					},
					targets,
					ai(target) {
						const player = get.player();
						return get.effect(target, _status.event.getTrigger().card, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const { targets } = event;
			trigger.targets.addArray(targets);
			game.log(targets, "成为了", trigger.card, "的额外目标");
		},
	},
	// 祁县
	pxqixian: {
		audio: 2,
		enable: "chooseToUse",
		filter(event, player) {
			if (["sha", "guohe"].every(name => !event.filterCard(get.autoViewAs({ name }, "unsure"), player, event))) {
				return false;
			}
			return player.hasCards("he", card => {
				return get.type(card) == "equip" && player.canRecast(card);
			});
		},
		usable: 1,
		chooseButton: {
			dialog(event, player) {
				var list = [];
				if (event.filterCard(get.autoViewAs({ name: "sha" }, "unsure"), player, event)) {
					list.push(["基本", "", "sha"]);
				}
				if (event.filterCard(get.autoViewAs({ name: "guohe" }, "unsure"), player, event)) {
					list.push(["锦囊", "", "guohe"]);
				}
				const dialog = ui.create.dialog("祁县", [list, "vcard"]);
				dialog.direct = true;
				return dialog;
			},
			check(button) {
				const player = get.player();
				return _status.event.getParent().type == "phase" ? player.getUseValue({ name: button.link[2] }) : 1;
			},
			backup(links, player) {
				return {
					filterCard(card, player) {
						if (get.type(card) != "equip") {
							return false;
						}
						return lib.filter.cardRecastable.apply(this, arguments);
					},
					log: false,
					popname: true,
					viewAs: {
						name: links[0][2],
						suit: "none",
						number: null,
						isCard: true,
						cards: [],
					},
					position: "he",
					ignoreMod: true,
					ai1(card) {
						const player = get.player();
						return 10 - get.value(card);
					},
					async precontent(event, trigger, player) {
						player.logSkill("pxqixian");
						const cards = event.result.cards;
						await player.recast(cards);
						event.result.card = {
							name: event.result.card.name,
							nature: event.result.card.nature,
							isCard: true,
						};
						event.result.cards = [];
					},
				};
			},
			prompt(links) {
				return "重铸一张装备牌，视为使用【" + get.translation(links[0][2]) + "】";
			},
		},
		hiddenCard(player, name) {
			if (name == "guohe") {
				return player.hasCards("he", card => {
					return (get.type(card) == "equip" && player.canRecast(card)) || _status.connectMode;
				});
			}
		},
		ai: {
			respondSha: true,
			skillTagFilter(player, tag, arg) {
				if (arg == "respond") {
					return false;
				}
				if (
					!player.hasCards("he", card => {
						return (get.type(card) == "equip" && player.canRecast(card)) || _status.connectMode;
					})
				) {
					return false;
				}
			},
			order: 10,
			result: { player: 1 },
		},
	},
	// 武乡
	pxwuxiang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxwuxiang");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const card = get.cardPile2("huogong");
			if (card) {
				await player.gain({ cards: [card], animate: "draw" });
			}
		},
	},
	// 冀州
	pxjizhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjizhou");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const card = get.cardPile2("wanjian");
			if (card) {
				await player.gain({ cards: [card], animate: "draw" });
			}
		},
	},
	// 渤海
	pxbohai: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxbohai") && player.hasCards("he", card => get.subtypes(card).includes("equip1"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseToDiscard({
					prompt: get.prompt2(event.skill),
					filterCard(card, player) {
						return get.subtypes(card).includes("equip1") && lib.filter.cardDiscardable(card, player);
					},
					position: "he",
					chooseonly: true,
					ai(card) {
						const player = get.player();
						let val = get.value(card);
						if (get.position(card) == "e" && val > 0) {
							val--;
						}
						return 10 - val;
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.discard(event.cards);
			await player.draw(2);
		},
	},
	// 常山
	pxchangshan: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxchangshan");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			while (cards.length < 2) {
				const card = get.cardPile2(card => !cards.includes(card) && get.name(card) == "shan");
				if (card) {
					cards.push(card);
				} else {
					break;
				}
			}
			if (cards.length) {
				await player.gain({ cards, animate: "draw" });
			}
		},
	},
	// 巨鹿
	pxjulu: {
		audio: 2,
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		usable: 1,
		filter(event, player) {
			const evt = event.getl(player);
			return (
				evt?.player === player &&
				evt.cards2?.some(card => {
					if (get.suit(card) != "spade") {
						return false;
					}
					const number = get.number(card);
					return typeof number == "number" && number >= 2 && number <= 9;
				})
			);
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 巨鹿
	pxpingyuan: {
		audio: 2,
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		usable: 1,
		filter(event, player) {
			if (player.hasCards("h")) {
				return false;
			}
			const evt = event.getl(player);
			return evt?.player === player && evt.hs?.length > 0;
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
		ai: {
			threaten: 0.8,
			effect: {
				player_use(card, player, target) {
					if (player.countCards("h") === 1 && !player.getStat().triggerSkill.pxpingyuan) {
						return [1, 0.8];
					}
				},
				target(card, player, target) {
					if (get.tag(card, "loseCard") && target.countCards("h") === 1 && !target.getStat().triggerSkill.pxpingyuan) {
						return 0.5;
					}
				},
			},
			noh: true,
			freeSha: true,
			freeShan: true,
			skillTagFilter(player, tag) {
				if (player.countCards("h") !== 1 || player.getStat().triggerSkill.pxpingyuan) {
					return false;
				}
			},
		},
	},
	// 荆州
	pxjingzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjingzhou") && player.hasCards("h") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCardTarget({
					prompt: get.prompt2(event.skill),
					filterCard: true,
					position: "h",
					selectCard: [1, Infinity],
					allowChooseAll: true,
					filterTarget: lib.filter.notMe,
					ai1(card) {
						return 6 - get.value(card);
					},
					ai2(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
				cards,
			} = event;
			await player.give(cards, target);
		},
	},
	// 南阳
	pxnanyang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxnanyang") && player.hasCards("he", card => get.type2(card) == "trick") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCardTarget({
					prompt: get.prompt2(event.skill),
					position: "he",
					filterCard(card, player) {
						return get.type2(card) == "trick" && lib.filter.cardRecastable(card, player);
					},
					filterTarget: lib.filter.notMe,
					ai1(card) {
						return 6 - get.value(card);
					},
					ai2(target) {
						const player = get.player();
						return get.recoverEffect(player, player, player) + get.recoverEffect(target, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
				cards,
			} = event;
			await player.recast(cards);
			await player.recover();
			await target.recover();
		},
	},
	// 上庸
	pxshangyong: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxshangyong") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget: lib.filter.notMe,
					ai(target) {
						const player = get.player();
						return get.effect(player, { name: "draw" }, player, player) + get.effect(target, { name: "draw" }, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await game.asyncDraw([player, target]);
		},
	},
	// 襄阳
	pxxiangyang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxxiangyang") && player.canMoveCard();
		},
		direct: true,
		async content(event, trigger, player) {
			await player.moveCard(get.prompt2(event.name)).set("logSkill", event.name);
		},
	},
	// 江夏
	pxjiangxia: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjiangxia") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget: lib.filter.notMe,
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await target.draw(2);
			await target.chooseToGive({
				target: player,
				position: "he",
				forced: true,
			});
		},
	},
	// 凉州
	pxliangzhou: {
		audio: 2,
		enable: "chooseToUse",
		viewAsFilter(player) {
			return player.hasCards("hes", card => get.color(card) === "black");
		},
		filterCard(card, player) {
			return get.color(card) === "black";
		},
		viewAs: { name: "sha" },
		position: "hes",
		prompt: "你可以将一张黑色牌当【杀】使用。",
		ai: {
			respondSha: true,
			skillTagFilter(player, tag, arg) {
				if (arg == "respond") {
					return false;
				}
				if (
					!player.hasCards("hes", card => {
						return get.color(card) === "black";
					})
				) {
					return false;
				}
			},
			order: 10,
			result: { player: 1 },
		},
	},
	// 居延
	pxjuyan: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjuyan");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			const list = [];
			while (cards.length < 3) {
				const card = get.cardPile2(cardx => get.subtype(cardx, player) == "equip1" && !cards.includes(cardx) && !list.includes(1 - (get.info(cardx).distance?.attackFrom || 0)));
				if (card) {
					cards.push(card);
					list.push(1 - (get.info(card).distance?.attackFrom || 0));
				} else {
					break;
				}
			}
			if (cards.length) {
				await player.gain({ cards, animate: "gain2" });
			}
		},
	},
	// 敦煌
	pxdunhuang: {
		audio: 2,
		trigger: { player: "shaMiss" },
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 玉门
	pxyumen: {
		targetprompt2: target => {
			const player = get.player(),
				card = get.card();
			if (get.type(card) == "trick" || (get.type(card) == "basic" && !["shan", "tao", "jiu", "du"].includes(card.name))) {
				if (target !== player && target.isLinked()) {
					return "不可响应";
				}
			}
		},
		onChooseToUse(event) {
			event.targetprompt2.add(lib.skill.pxyumen.targetprompt2);
		},
		onChooseTarget(event) {
			event.targetprompt2.add(lib.skill.pxyumen.targetprompt2);
		},
		audio: 2,
		trigger: { player: "useCard" },
		filter(event, player) {
			return game.hasPlayer(current => current.isLinked());
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.filterPlayer(current => current.isLinked()));
		},
		ai: {
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				return arg?.target?.isLinked();
			},
		},
	},
	// 武威
	pxwuwei: {
		audio: 2,
		trigger: { player: "useCard2" },
		filter(event, player) {
			return (
				get.is.damageCard(event.card) &&
				game.hasPlayer(target => {
					return !event.targets.includes(target) && lib.filter.targetEnabled2(event.card, player, target) && lib.filter.targetInRange(event.card, player, target);
				})
			);
		},
		usable: 1,
		async cost(event, trigger, player) {
			const targets = game.filterPlayer(target => {
				return !trigger.targets.includes(target) && lib.filter.targetEnabled2(trigger.card, player, target) && lib.filter.targetInRange(trigger.card, player, target);
			});
			event.result = await player
				.chooseTarget({
					prompt: get.prompt(event.skill),
					prompt2: `为${get.translation(trigger.card)}额外指定一个目标`,
					filterTarget(card, player, target) {
						return get.event().targets.includes(target);
					},
					targets,
					ai(target) {
						const player = get.player();
						return get.effect(target, _status.event.getTrigger().card, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const { targets } = event;
			trigger.targets.addArray(targets);
			game.log(targets, "成为了", trigger.card, "的额外目标");
		},
	},
	// 梁州
	pxliangzhoux: {
		audio: 2,
		trigger: { target: "useCardToTargeted" },
		filter(event, player) {
			return event.card?.name == "sha" && event.player.hasCards("he") && event.player.isIn();
		},
		forced: true,
		locked: false,
		logTarget: "player",
		async content(event, trigger, player) {
			await event.targets[0].chooseToDiscard({ position: "he", forced: true });
		},
	},
	// 汉中
	pxhanzhong: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxhanzhong") && game.hasPlayer(current => current != player && current.countCards("h") + player.countCards("h") > 0);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target != player && target.countCards("h") + player.countCards("h") > 0;
					},
					ai(target) {
						const player = get.player();
						return (target.countCards("h") - player.countCards("h")) * -get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.swapHandcards(event.targets[0]);
		},
	},
	// 巴西
	pxbaxi: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxbaxi") && game.hasPlayer(current => current != player && current.hasCards("h"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target != player && target.hasCards("h");
					},
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			target.addSkill(`${event.name}_effect`);
			target.addGaintag(target.getCards("h"), `${event.name}_effect`);
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove(player, skill) {
					player.removeGaintag(skill);
				},
				mod: {
					cardUsable(card, player) {
						if ([card].concat(card.cards || []).some(cardx => get.itemtype(cardx) === "card" && cardx.hasGaintag("pxbaxi_effect"))) {
							return Infinity;
						}
					},
				},
			},
		},
	},
	// 绵竹
	pxmianzhu: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = get.cards(3, true);
			const result = await player
				.chooseButton({
					createDialog: ["绵竹：你可以获得其中类型不同的牌各一张", cards],
					selectButton: [1, 3],
					filterButton(button) {
						const card = button.link;
						const type = get.type2(card, false);
						const types = ui.selected.buttons.map(btn => get.type2(btn.link, false));
						return !types.includes(type);
					},
				})
				.forResult();
			if (result?.bool) {
				await player.gain({ cards: result.links, animate: "gain2" });
			}
		},
	},
	// 涪陵
	pxfuling: {
		mod: {
			canBeDiscarded(card, player, target) {
				if (get.position(card) == "e" && player != target) {
					return false;
				}
			},
		},
		locked: false,
		audio: 2,
	},
	// 宁州
	pxningzhou: {
		audio: 2,
		trigger: {
			player: "useCard",
			source: "damageBefore",
		},
		filter(event, player) {
			return event.card?.name == "sha";
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			if (trigger.name == "useCard") {
				trigger.customArgs.default.directHit2 = true;
				game.log(trigger.card, "不能被抵消");
			} else {
				trigger.cancel();
				await trigger.player.loseHp(trigger.num);
			}
		},
		ai: { jueqing: true },
	},
	// 滇池
	pxdianchi: {
		audio: 2,
		trigger: { source: "damageEnd" },
		filter(event, player) {
			return event.player.isIn() && event.hasNature("fire");
		},
		usable: 1,
		check(event, player) {
			return get.effect(event.player, { name: "losehp" }, player, player) > 0;
		},
		logTarget: "player",
		prompt2(event, player) {
			return `令${get.translation(event.player)}失去1点体力`;
		},
		async content(event, trigger, player) {
			await event.targets[0].loseHp();
		},
	},
	// 哀牢
	pxailao: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxailao");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					ai(target) {
						const player = get.player();
						return -get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			const result =
				target.countCards("he") < 2
					? { bool: false }
					: await target
							.chooseToDiscard({
								prompt: `${get.translation(player)}对你发动了【哀牢】`,
								prompt2: `是否弃置两张牌？或者点击“取消”失去1点体力`,
								selectCard: 2,
								ai(card) {
									if (get.event().goon) {
										return 0;
									}
									return 6.5 - get.value(card);
								},
								goon: get.effect(target, { name: "losehp" }, target, target) > 0,
							})
							.forResult();
			if (!result?.bool) {
				await target.loseHp();
			}
		},
	},
	// 句町
	pxquting: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxquting");
		},
		check(event, player) {
			return get.effect(event.player, { name: "losehp" }, player, player) > 0 || player.hp >= 2;
		},
		prompt2: "失去1点体力，然后摸三张牌",
		async content(event, trigger, player) {
			await player.loseHp();
			await player.draw(3, "nodelay");
		},
	},
	// 南涪
	pxnanfu: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxnanfu");
		},
		check(event, player) {
			if (get.effect(event.player, { name: "losehp" }, player, player) > 0) {
				return true;
			}
			return player.hp >= 2 && player.hasValueTarget({ name: "sha" }, false);
		},
		prompt2: "失去1点体力，然后视为使用一张【杀】",
		async content(event, trigger, player) {
			await player.loseHp();
			await player.chooseUseTarget({ name: "sha", isCard: true }, true, false);
		},
	},
	// 秦州
	pxqinzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxqinzhou") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget: lib.filter.notMe,
					ai(target) {
						const player = get.player();
						return (1 + target.countCards("h")) * -get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			target.addSkill(event.name + "_effect");
			target.markAuto(event.name + "_effect", [player]);
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove: true,
				intro: { content: "使用的下一张牌对$无效" },
				trigger: { player: "useCard1" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					trigger.excluded.addArray(player.getStorage(event.name));
					player.removeSkill(event.name);
				},
			},
		},
	},
	// 陇西
	pxlongxi: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlongxi");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const card = get.cardPile2(cardx => get.subtypes(cardx).includes("equip3"));
			if (card) {
				await player.gain({ cards: [card], animate: "draw" });
			}
		},
	},
	// 天水
	pxtianshui: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxtianshui") && game.hasPlayer(current => current.hasDiscardableCards(player, "h"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.hasDiscardableCards(player, "h");
					},
					ai(target) {
						const player = get.player();
						return get.effect(target, { name: "guohe_copy", position: "h" }, player, player) > 0;
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			const result = await player
				.discardPlayerCard({
					target,
					position: "h",
					forced: true,
				})
				.forResult();
			if (result?.links?.length) {
				if (get.name(result.links[0], target) !== "sha") {
					await player.draw(2);
				}
			}
		},
	},
	// 武都
	pxwudu: {
		mark: true,
		intro: { content: "使用牌无任何次数限制" },
		mod: {
			cardUsable(card, player, num) {
				return Infinity;
			},
		},
		audio: 2,
		trigger: { player: "useCard1" },
		forced: true,
		locked: false,
		filter(event, player) {
			return event.addCount !== false;
		},
		async content(event, trigger, player) {
			trigger.addCount = false;
			const stat = player.getStat().card,
				name = trigger.card.name;
			if (typeof stat[name] == "number") {
				stat[name]--;
			}
		},
	},
	// 阴平
	pxyinping: {
		mark: true,
		intro: { content: "其他角色计算与你的距离+1" },
		mod: {
			globalTo(from, to, distance) {
				return distance + 1;
			},
		},
	},
	// 青州
	pxqingzhou: {
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			if (!event.addSkill.includes("pxqingzhou")) {
				return false;
			}
			const hs = player.getCards("h");
			if (!hs.length) {
				return false;
			}
			return hs.every(card => lib.filter.cardDiscardable(card, player, "pxqingzhou"));
		},
		prompt2(event, player) {
			const cards = player.getCards("h");
			return `弃置${get.translation(cards)}摸${get.cnNumber(cards.length)}张牌`;
		},
		async content(event, trigger, player) {
			const cards = player.getCards("h");
			await player.discard(cards);
			await player.draw(cards.length);
		},
	},
	// 乐安
	pxlean: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlean");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			const card = get.cardPile2(cardx => get.name(cardx, false) == "sha" && get.natureList(cardx).length > 0);
			if (card) {
				cards.push(card);
			}
			const card2 = get.cardPile2(cardx => get.name(cardx, false) == "tiesuo");
			if (card2) {
				cards.push(card2);
			}
			if (cards.length) {
				await player.gain({ cards, animate: "draw" });
			}
		},
	},
	// 东莱
	pxdonglai: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxdonglai");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					ai(target) {
						const player = get.player();
						return (1 + target.countCards("h")) * get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			target.addSkill(event.name + "_effect");
		},
		subSkill: {
			effect: {
				charlotte: true,
				mark: true,
				intro: { content: "使用下一张牌无距离和次数限制" },
				mod: {
					targetInRange(card, player, target) {
						return true;
					},
					cardUsable(card, player, num) {
						return Infinity;
					},
				},
				trigger: { player: "useCard1" },
				filter(event, player) {
					return event.addCount !== false;
				},
				forced: true,
				popup: false,
				silent: true,
				firstDo: true,
				async content(event, trigger, player) {
					player.removeSkill(event.name);
					if (trigger.addCount !== false) {
						trigger.addCount = false;
						const stat = player.getStat().card,
							name = trigger.card.name;
						if (typeof stat[name] === "number") {
							stat[name]--;
						}
					}
				},
			},
		},
	},
	// 临淄
	pxlinzi: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlinzi");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			while (cards.length < 3) {
				const card = get.discardPile(cardx => get.suit(cardx, false) == "club" && !cards.includes(cardx), "random");
				if (card) {
					cards.push(card);
				} else {
					break;
				}
			}
			if (cards.length) {
				await player.gain({ cards, animate: "gain2" });
			}
		},
	},
	// 北海
	pxbeihai: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxbeihai") && player.countCards("h") < player.maxHp;
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.drawTo(player.maxHp);
		},
	},
	// 司州
	pxsizhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxsizhou") && game.hasPlayer(current => current != player && current.hasGainableCards(player, "h"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target != player && target.hasGainableCards(player, "h");
					},
					ai(target) {
						const player = get.player();
						return get.effect(target, { name: "shunshou_copy", position: "h" }, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			await player.gainPlayerCard({
				target,
				position: "h",
				forced: true,
			});
		},
	},
	// 闻喜
	pxwenxi: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			const suit = get.suit(event.card);
			return player.getHistory("useCard", evt => get.suit(evt.card) == suit).indexOf(event) == 0;
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 邯郸
	pxhandan: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			if (get.type(event.card) != "trick" || get.is.damageCard(event.card)) {
				return false;
			}
			return event.cards.someInD();
		},
		usable: 1,
		async cost(event, trigger, player) {
			const cards = trigger.cards.filterInD();
			event.result = await player
				.chooseTarget({
					prompt: get.prompt(event.skill),
					prompt2: `令一名角色获得${get.translation(cards)}`,
					ai(target) {
						const player = get.player();
						if (target.hasJudge("lebu")) {
							return 0;
						}
						let att = get.attitude(player, target),
							name = _status.event.cards[0].name;
						if (att < 3) {
							return 0;
						}
						if (target.hasSkillTag("nogain")) {
							att /= 10;
						}
						if (name === "wuxie" && target.needsToDiscard(_status.event.cards)) {
							att /= 5;
						}
						return att / (1 + get.distance(player, target, "absolute"));
					},
					cards,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].gain(trigger.cards.filterInD(), "gain2");
		},
	},
	// 弘农
	pxhongnong: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxhongnong") && player.hasCards("he", card => get.type(card) == "equip");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					prompt: get.prompt2(event.skill),
					selectCard: [1, Infinity],
					filterCard(card, player) {
						return get.type(card) == "equip" && lib.filter.cardRecastable(card, player);
					},
					ai(card) {
						return 8 - get.value(card);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.recast(event.cards);
			await player.recover();
		},
	},
	// 温县
	pxwenxian: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxwenxian");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.gainMaxHp();
			await player.recover();
			const card = game.createCard("xuwangzhimian", "club", 4);
			await player.gain({ cards: [card] });
		},
	},
	// 徐州
	pxxuzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxxuzhou") && game.hasPlayer(current => current != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget: lib.filter.notMe,
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			target.addSkill(event.name + "_effect");
		},
		subSkill: {
			effect: {
				charlotte: true,
				mark: true,
				intro: { content: "你于回合外使用牌后，摸一张牌" },
				trigger: { player: "useCardAfter" },
				filter(event, player) {
					return player != _status.currentPhase;
				},
				forced: true,
				async content(event, trigger, player) {
					await player.draw();
				},
			},
		},
	},
	// 琅琊
	pxlangya: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlangya");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.chooseToGuanxing(5);
		},
	},
	// 彭城
	pxpengcheng: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxpengcheng") && game.hasPlayer(current => current != player && current.hasCards("he"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target != player && target.hasCards("he");
					},
					ai(target) {
						const player = get.player();
						let att = get.attitude(player, target);
						if (att < 0 && target.isHealthy()) {
							att--;
						}
						if (att > 0 && target.isDamaged()) {
							att++;
						}
						return att;
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			await target.chooseToGive({
				target: player,
				position: "he",
				forced: true,
			});
			await target.recover();
		},
	},
	// 东海
	pxdonghai: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxdonghai");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			target.addSkill(event.name + "_effect");
		},
		subSkill: {
			effect: {
				charlotte: true,
				mark: true,
				intro: { content: "下个摸牌阶段多摸一张牌" },
				trigger: { player: "phaseDrawBegin2" },
				filter(event, player) {
					return !event.numFixed;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					player.removeSkill(event.name);
					trigger.num++;
				},
			},
		},
	},
	// 广陵
	pxguangling: {
		audio: 2,
		enable: "chooseToUse",
		viewAsFilter(player) {
			return player.countCards("hes") > 1;
		},
		filterCard: true,
		selectCard: 2,
		viewAs: { name: "wugu" },
		position: "hes",
		prompt: "你可以将两张牌当【五谷丰登】使用。",
	},
	// 兖州
	pxyanzhou: {
		audio: 2,
		trigger: { player: "recoverAfter" },
		usable: 1,
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 泰山
	pxtaishan: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxtaishan");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const card = game.createCard("chiwenyupei", "diamond", 4);
			await player.gain({ cards: [card], animate: "gain2" });
		},
	},
	// 螭纹玉佩
	chiwenyupei: {
		equipSkill: true,
		trigger: { player: ["phaseUseEnd", "phaseDrawBegin2"] },
		filter(event, player) {
			if (event.name == "phaseUse") {
				return player.isDamaged();
			}
			return player.isHealthy() && !event.numFixed;
		},
		forced: true,
		async content(event, trigger, player) {
			if (trigger.name == "phaseUse") {
				await player.recover();
			} else {
				trigger.num += 2;
			}
		},
	},
	// 鄄城
	pxjuancheng: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjuancheng");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			while (true) {
				const judgeEvent = player.judge({
					judge: card => {
						if (get.color(card) == "black") {
							return 1.5;
						}
						return -1.5;
					},
					judge2: result => result.bool,
				});
				if (get.mode() != "guozhan" && !player.hasSkillTag("rejudge")) {
					judgeEvent.set("callback", async event => {
						if (event.judgeResult.color == "black" && get.position(event.card, true) == "o") {
							await player.gain(event.card, "gain2");
						}
					});
				} else {
					judgeEvent.set("callback", async event => {
						if (event.judgeResult.color == "black") {
							event.getParent().orderingCards.remove(event.card);
						}
					});
				}
				const result = await judgeEvent.forResult();
				if (result?.bool && result?.card) {
					cards.push(result.card);
				} else {
					break;
				}
			}
			if (cards.someInD()) {
				await player.gain({
					cards: cards.filterInD(),
					animate: "gain2",
				});
			}
		},
	},
	// 陈留
	pxchenliu: {
		audio: 2,
		trigger: { player: "phaseDiscardBefore" },
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.cancel();
		},
	},
	// 任城
	pxrencheng: {
		mod: {
			maxHandcard(player, num) {
				return num + player.countCards("h", card => get.name(card) == "sha");
			},
		},
		locked: false,
	},
	// 扬州
	pxyangzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxyangzhou") && game.hasPlayer(current => current != player && current.isDamaged());
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target != player && target.isDamaged();
					},
					ai(target) {
						const player = get.player();
						return get.recoverEffect(target, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].recover();
		},
	},
	// 寿春
	pxshouchun: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxshouchun");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].gainMaxHp();
		},
	},
	// 合肥
	pxhefei: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxhefei") && player.hasCards("he");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseToDiscard({
					prompt: get.prompt2(event.skill),
					position: "he",
					selectCard: [1, 2],
					ai(card) {
						return 6.5 - get.value(card);
					},
					chooseonly: true,
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await player.discard(event.cards);
			await player.draw(event.cards.length);
		},
	},
	// 居巢
	pxjuchao: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxjuchao") && game.hasPlayer(current => current.hasDiscardableCards(player, "he"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.hasDiscardableCards(player, "he");
					},
					ai(target) {
						const player = get.player();
						return get.effect(target, { name: "guohe_copy2" }, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			for (const target of [player, event.targets[0]].sortBySeat()) {
				await player.discardPlayerCard({
					target,
					position: "he",
					forced: true,
				});
			}
		},
	},
	// 庐江
	pxlujiang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlujiang") && game.hasPlayer(current => player.canCompare(current));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return player.canCompare(target);
					},
					ai(target) {
						const { player, goon } = get.event();
						if (!goon) {
							return 0;
						}
						return -get.attitude(player, target);
					},
				})
				.set(
					"goon",
					player.needsToDiscard() ||
						player.hasCards("h", card => {
							const val = get.value(card);
							if (val < 0) {
								return true;
							}
							if (val <= 5) {
								return card.number >= 11;
							}
							if (val <= 6) {
								return card.number >= 12;
							}
							return false;
						})
				)
				.forResult();
		},
		async content(event, trigger, player) {
			const result = await player.chooseToCompare(event.targets[0]).forResult();
			if (result?.winner?.isIn()) {
				await result.winner?.draw(2);
			}
		},
	},
	// 益州
	pxyizhou: {
		mod: {
			targetEnabled(card, player, target, result) {
				if (get.type(card, null, player) == "delay") {
					return false;
				}
			},
		},
		locked: false,
	},
	// 成都
	pxchengdu: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			return event.targets?.includes(player);
		},
		usable: 1,
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 临邛
	pxlinqiong: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxlinqiong") && game.hasPlayer(current => current.hasCards("he"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt(event.skill),
					prompt2: "令任意名角色同时弃置一张牌",
					selectTarget: [1, Infinity],
					filterTarget(card, player, target) {
						return target.hasCards("he");
					},
					ai(target) {
						const player = get.player();
						return -get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const targets = event.targets.sortBySeat();
			const result = await player
				.chooseCardOL(targets, "he", true, "临邛：选择弃置一张牌", function (card, player) {
					return lib.filter.cardDiscardable(card, player, "pxlinqiong");
				})
				.set("ai", get.unuseful)
				.forResult();
			const lose_list = [];
			for (let i = 0; i < result.length; i++) {
				const current = targets[i],
					card = result[i].cards[0];
				lose_list.push([current, result[i].cards]);
			}
			await game.loseAsync({ lose_list }).setContent("discardMultiple");
		},
	},
	// 牂牁
	pxzangke: {
		audio: 2,
		trigger: { player: "damageEnd" },
		filter(event, player) {
			if (!event.source?.isIn()) {
				return false;
			}
			return player.hasCards("he", card => {
				return lib.filter.cardDiscardable(card, player, "pxzangke");
			});
		},
		async cost(event, trigger, player) {
			const { source: target } = trigger;
			event.result = await player
				.chooseToDiscard({
					prompt: get.prompt(event.skill, target),
					position: "he",
					prompt2: "弃置你与其的各一张牌",
					ai(card) {
						return _status.event.goon ? 6 - get.value(card) : 0;
					},
				})
				.set("chooseonly", true)
				.set(
					"goon",
					get.attitude(player, target) < 0 ||
						player
							.getCards("h")
							.concat(target.getCards("h"))
							.filter(card => get.value(card) < 5.5).length >= 2
				)
				.forResult();
		},
		async content(event, trigger, player) {
			const { source: target } = trigger;
			await player.discard(event.cards);
			await player.discardPlayerCard({
				target,
				position: "he",
				forced: true,
			});
		},
	},
	// 朱提
	pxzhuti: {
		audio: 2,
		trigger: { player: "damageBefore" },
		filter(event, player) {
			return event.hasNature();
		},
		usable: 1,
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.cancel();
			await player.recover(trigger.num);
		},
	},
	// 雍州
	pxyongzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxyongzhou");
		},
		prompt2(event, player) {
			let str = "摸两张牌";
			const num = player.countCards("h") + 2 - player.getHandcardLimit();
			if (num > 0) {
				str += `，然后弃置${get.cnNumber(num)}张牌`;
			}
			str += "。";
			return str;
		},
		check(event, player) {
			const num = player.countCards("h") + 2 - player.getHandcardLimit();
			return num <= 0;
		},
		async content(event, trigger, player) {
			await player.draw({ num: 2 });
			const num = player.countCards("h") - player.getHandcardLimit();
			const disnum = num > 0 ? Math.min(num, player.countDiscardableCards(player, "h")) : 0;
			if (disnum > 0) {
				await player.chooseToDiscard({
					prompt: "将手牌弃至手牌上限",
					selectCard: disnum,
					forced: true,
					allowChooseAll: true,
				});
			}
		},
	},
	// 安定
	pxanding: {
		audio: 2,
		trigger: { player: "damageBegin4" },
		filter(event, player) {
			return event.hasNature() && !event.notLink();
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.cancel();
		},
	},
	// 冯翊
	pxfengyi: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxfengyi") && player.isDamaged();
		},
		prompt2: "你可以回复1点体力",
		check(event, player) {
			return get.recoverEffect(player, player, player) > 0;
		},
		async content(event, trigger, player) {
			await player.recover();
		},
	},
	// 扶风
	pxfufeng: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxfufeng");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const types = player
				.getCards("h")
				.map(card => get.type2(card))
				.toUniqued();
			const card = get.cardPile2(cardx => !types.includes(get.type2(cardx)));
			if (card) {
				await player.gain({ cards: [card], animate: "gain2" });
			}
		},
	},
	// 京兆
	pxjingzhao: {
		audio: 2,
		trigger: { target: "useCardToTargeted" },
		filter(event, player) {
			if (get.name(event.card, false) == "sha") {
				return game.hasGlobalHistory("useCard", evt => get.type(evt.card, null, false) == "trick" && get.is.damageCard(evt.card) && evt.targets?.includes(player));
			} else if (get.type(event.card, null, false) == "trick" && get.is.damageCard(event.card)) {
				return game.hasGlobalHistory("useCard", evt => evt.card.name == "sha" && evt.targets?.includes(player));
			}
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.getParent().excluded.add(player);
		},
	},
	// 幽州
	pxyouzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxyouzhou");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			await player.gainMaxHp();
		},
	},
	// 玄菟
	pxxuantu: {
		audio: 2,
		trigger: { global: "dying" },
		usable: 1,
		filter(event, player) {
			return event.reason?.cards?.someInD();
		},
		forced: true,
		locked: false,
		prompt2(event, player) {
			return `获得${get.translation(event.reason.cards.filterInD())}`;
		},
		async content(event, trigger, player) {
			const cards = trigger.reason.cards.filterInD();
			await player.gain({ cards, animate: "gain2" });
		},
	},
	// 北平
	pxbeiping: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxbeiping");
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			const cards = [];
			while (cards.length < 2) {
				const card = get.cardPile2(cardx => get.name(cardx) == "sha" && !cards.includes(cardx));
				if (card) {
					cards.push(card);
				} else {
					break;
				}
			}
			if (cards.length) {
				await player.gain({ cards, animate: "draw" });
			}
		},
	},
	// 范阳
	pxfanyang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxfanyang") && game.hasPlayer(current => player.inRange(current));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return player.inRange(target);
					},
					ai(target) {
						const player = get.player();
						return get.damageEffect(target, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].damage();
		},
	},
	// 带方
	pxdaifang: {
		targetprompt2: target => {
			const player = get.player(),
				card = get.card();
			if (card?.name == "sha" && game.hasNature(card)) {
				return "不可响应";
			}
		},
		onChooseToUse(event) {
			event.targetprompt2.add(lib.skill.pxdaifang.targetprompt2);
		},
		onChooseTarget(event) {
			event.targetprompt2.add(lib.skill.pxdaifang.targetprompt2);
		},
		audio: 2,
		trigger: { player: "useCard" },
		filter(event, player) {
			return event.card.name == "sha" && game.hasNature(event.card);
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.players);
			game.log(player, "令", trigger.card, "不可响应");
		},
		ai: {
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				return arg?.card?.name == "sha" && game.hasNature(arg.card);
			},
		},
	},
	// 豫州
	pxyuzhou: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxyuzhou") && !player.isLinked() && game.hasPlayer(current => current.getHp() < player.getHp() && current.isDamaged());
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.getHp() < player.getHp() && target.isDamaged();
					},
					ai(target) {
						const player = get.player();
						return get.recoverEffect(target, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await player.link(true);
			await target.recover();
		},
	},
	// 许昌
	pxxuchang: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxxuchang") && game.hasPlayer(current => current.getAttackRange() < player.getAttackRange());
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.getAttackRange() < player.getAttackRange();
					},
					ai(target) {
						const player = get.player();
						return get.attitude(player, target);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const num = player.getAttackRange();
			const num2 = target.getAttackRange();
			if (num2 < num) {
				target.addSkill(event.name + "_effect");
				target.addMark(event.name + "_effect", num - num2, false);
			}
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove: true,
				intro: { content: "攻击范围+#" },
				mod: {
					attackRange(player, num) {
						return num + player.countMark("pxxuchang_effect");
					},
				},
				markimage: "image/card/attackRange.png",
			},
		},
	},
	// 沛县
	pxpeixian: {
		targetprompt2: target => {
			const player = get.player(),
				card = get.card();
			if (card && get.type(card) == "trick") {
				return "不可响应";
			}
		},
		onChooseToUse(event) {
			event.targetprompt2.add(lib.skill.pxpeixian.targetprompt2);
		},
		onChooseTarget(event) {
			event.targetprompt2.add(lib.skill.pxpeixian.targetprompt2);
		},
		audio: 2,
		trigger: { player: "useCard" },
		filter(event, player) {
			return get.type(event.card) == "trick";
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.players);
			game.log(player, "令", trigger.card, "不可响应");
		},
		ai: {
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				return arg?.card && get.type(arg.card) == "trick";
			},
		},
	},
	// 谯县
	pxqiaoxian: {
		audio: 2,
		trigger: { player: "damageEnd" },
		prompt2: "摸一张牌",
		async content(event, trigger, player) {
			await player.draw();
		},
	},
	// 汝南
	pxrunan: {
		audio: 2,
		trigger: { player: "changeSkillsAfter" },
		filter(event, player) {
			return event.addSkill.includes("pxrunan") && player.getHandcardLimit() > 0;
		},
		async cost(event, trigger, player) {
			const num = player.getHandcardLimit();
			event.result = await player
				.chooseTarget({
					prompt: get.prompt(event.skill),
					prompt2: `令一名角色摸${get.cnNumber(num)}张牌`,
					ai(target) {
						const player = get.player();
						return get.effect(target, { name: "draw" }, player, player);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].draw(player.getHandcardLimit());
		},
	},
	//曹婴
	ollingren: {
		audio: "xinfu_lingren",
		//trigger: { player: "useCardToPlayered" },
		trigger: { player: "useCard" },
		filter(event, player) {
			/*if (event.getParent().triggeredTargets3.length > 1) {
				return false;
			}*/
			if (!["basic", "trick"].includes(get.type(event.card))) {
				return false;
			}
			return get.is.damageCard(event.card) && event.targets?.length > 0;
		},
		usable: 1,
		derivation: ["new_rejianxiong", "rexingshang"],
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.skill), "选择一名目标角色并猜测其手牌构成", (card, player, target) => {
					return _status.event.targets.includes(target);
				})
				.set("ai", target => {
					return 2 - get.attitude(get.player(), target);
				})
				.set("targets", trigger.targets)
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const list = ["basic", "trick", "equip"].map(type => ["", "", "caoying_" + type]);
			const result = await player
				.chooseButton(["凌人：猜测其有哪些类别的手牌", [list, "vcard"]], [0, 3], true)
				.set("ai", button => {
					return get.event().choice.includes(button.link[2].slice(8));
				})
				.set(
					"choice",
					(() => {
						if (!target.countCards("h")) {
							return [];
						}
						let choice = [],
							known = target.getKnownCards(player),
							unknown = target.getCards("h", i => !known.includes(i));
						for (let i of known) {
							choice.add(get.type2(i, target));
						}
						if (!unknown.length || choice.length > 2) {
							return choice;
						}
						let rand = 0.05;
						if (!choice.includes("basic")) {
							if (unknown.some(i => get.type(i, null, target) === "basic")) {
								rand = 0.95;
							}
							if (Math.random() < rand) {
								choice.push("basic");
							}
						}
						if (!choice.includes("trick")) {
							if (unknown.some(i => get.type(i, "trick", target) === "trick")) {
								rand = 0.9;
							} else {
								rand = 0.1;
							}
							if (Math.random() < rand) {
								choice.push("trick");
							}
						}
						if (!choice.includes("equip")) {
							if (unknown.some(i => get.type(i, null, target) === "equip")) {
								rand = 0.75;
							} else {
								rand = 0.25;
							}
							if (Math.random() < rand) {
								choice.push("equip");
							}
						}
						return choice;
					})()
				)
				.forResult();
			if (!result?.bool) {
				return;
			}
			const choices = result.links.map(i => i[2].slice(8));
			if (!event.isMine() && !event.isOnline()) {
				await game.delayx();
			}
			let num = 0;
			["basic", "trick", "equip"].forEach(type => {
				if (choices.includes(type) == target.hasCard(card => get.type2(card, target) === type, "h")) {
					num++;
				}
			});
			player.popup("猜对" + get.cnNumber(num) + "项");
			game.log(player, "猜对了" + get.cnNumber(num) + "项");
			if (num > 0) {
				player.addTempSkill(`${event.name}_damage`);
				const map = player.getStorage(`${event.name}_damage`, {});
				map[target.playerid] ??= 0;
				map[target.playerid]++;
				player.setStorage(`${event.name}_damage`, map, true);
			}
			if (num > 1) {
				if (trigger.addCount != false) {
					trigger.addCount = false;
					const stat = player.getStat().card,
						name = trigger.card.name;
					if (typeof stat[name] == "number") {
						stat[name]--;
					}
					game.log(trigger.card, "不计入次数");
				}
				await player.draw(2);
			}
			if (num > 2) {
				await player.addTempSkills(get.info(event.name).derivation, { player: "phaseBegin" });
			}
		},
		ai: { threaten: 2.4 },
		subSkill: {
			damage: {
				audio: "ollingren",
				charlotte: true,
				onremove: true,
				init(player, skill) {
					player.storage[skill] = {};
				},
				intro: {
					name: "凌人（加伤）",
					markcount: () => 0,
					content(storage, player) {
						if (!storage) {
							return "无效果";
						}
						let str = "";
						for (const id in storage) {
							const target = _status.connectMode ? lib.playerOL[id] : game.playerMap[id];
							const num = storage[id];
							str += `<li>${get.translation(target)}：+${num}<br>`;
						}
						return str;
					},
				},
				trigger: {
					source: "damageBegin1",
				},
				filter(event, player) {
					return player.getStorage("ollingren_damage", {})[event.player.playerid] > 0;
				},
				forced: true,
				logTarget: "player",
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					const storage = player.getStorage(event.name, {});
					const num = storage[target.playerid];
					delete storage[target.playerid];
					if (!Object.keys(storage).length) {
						player.removeSkill(event.name);
					} else {
						player.setStorage(event.name, storage, true);
					}
					trigger.num += num;
				},
			},
		},
	},
	//皇甫嵩
	
	
	//逄纪
	olbiguo: {
		audio: 2,
		trigger: { player: "phaseDrawEnd" },
		filter(event, player) {
			return player.hasDiscardableCards(player, "he");
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseToDiscard({
					prompt: get.prompt2(event.skill),
					position: "he",
					ai(card) {
						return 6 - get.value(card);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const { cards: discard } = event;
			await player.modedDiscard({ cards: discard });
			const cards = ["basic", "trick", "equip"].map(type => get.cardPile2(card => get.type2(card) == type));
			if (cards.length) {
				await player.showCards(cards, get.translation(player) + "发动了【愎果】");
				await player.gain({ cards, animate: "gain2" });
			}
			player.addTempSkill(`${event.name}_effect`);
		},
		subSkill: {
			effect: {
				audio: "olbiguo",
				charlotte: true,
				trigger: {
					target: "useCardToTargeted",
				},
				filter(event, player) {
					return game.hasPlayer(target => player.canCompare(target));
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget({
							prompt: get.prompt(event.skill),
							prompt2: "可以与一名其他角色拼点，没赢的角色本回合不能使用或打出与双方拼点牌类型相同的牌",
							filterTarget(card, player, target) {
								return player.canCompare(target);
							},
							ai(target) {
								return -get.attitude(_status.event.player, target) / target.countCards("h");
							},
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					const result = await player.chooseToCompare(target).set("small", player.hasSkill("oldouyu")).forResult();
					const types = [get.type2(result.player), get.type2(result.target)].unique();
					[player, target].forEach(target => {
						if (target != result.winner) {
							target.addTempSkill("olbiguo_debuff");
							target.markAuto("olbiguo_debuff", types);
						}
					});
				},
			},
			debuff: {
				charlotte: true,
				onremove: true,
				intro: {
					content: "不能使用或打出$牌",
				},
				mod: {
					cardEnabled(card, player) {
						if (player.getStorage("olbiguo_debuff").includes(get.type2(card))) {
							return false;
						}
					},
					cardSavable(card, player) {
						if (player.getStorage("olbiguo_debuff").includes(get.type2(card))) {
							return false;
						}
					},
					cardRespondable(card, player) {
						if (player.getStorage("olbiguo_debuff").includes(get.type2(card))) {
							return false;
						}
					},
				},
			},
		},
	},
	oldouyu: {
		audio: 2,
		trigger: {
			global: "compareCardShowBefore",
		},
		filter(event, player) {
			if (event.player == player) {
				return true;
			}
			if (event.targets?.length) {
				return event.targets.includes(player);
			} else {
				return event.target == player;
			}
		},
		async cost(event, trigger, player) {
			if (trigger.targets?.length) {
				const targets = [trigger.player, ...trigger.targets].remove(player);
				event.result = await player
					.chooseTarget({
						prompt: get.prompt2(event.skill),
						filterTarget(card, player, target) {
							return get.event().targets.includes(target);
						},
						ai(target) {
							return Math.random() - 0.5;
						},
					})
					.set("targets", targets)
					.forResult();
			} else {
				const target = trigger.player == player ? trigger.target : trigger.player;
				event.result = await player
					.chooseBool({
						prompt: get.prompt2(event.skill, target),
						choice: true,
					})
					.forResult();
				event.result.targets = [target];
			}
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const targets = [player, target];
			game.log(targets, "交换了拼点牌");
			if (trigger.targets?.length) {
				const { cardlist, lose_list } = trigger;
				const [card1] = lose_list.find(i => i[0] === targets[0])[1];
				const [card2] = lose_list.find(i => i[0] === targets[1])[1];
				const index1 = cardlist.indexOf(card1);
				const index2 = cardlist.indexOf(card2);
				if (index1 >= 0 && index2 >= 0) {
					[cardlist[index1], cardlist[index2]] = [cardlist[index2], cardlist[index1]];
				} else {
					trigger.card1 = index1 < 0 ? card2 : card1;
					cardlist[index1 < 0 ? index2 : index1] = index1 < 0 ? card1 : card2;
				}
			} else {
				const list = [trigger.card1, trigger.card2];
				trigger.card1 = list[1];
				trigger.card2 = list[0];
			}
			player
				.when({ global: ["chooseToCompareAfter", "compareMultipleAfter"] })
				.filter(evt => {
					if (evt.name == "chooseToCompare") {
						return evt == trigger;
					}
					return evt.getParent() == trigger;
				})
				.then(async (event, trigger, player) => {
					const winner = trigger.winner || trigger.result.winner;
					if (winner == player) {
						await player.draw(2);
					}
				});
		},
	},
	//董予安
	olhexu: {
		audio: 2,
		mod: {
			maxHandcard(player, num) {
				return (
					num +
					player
						.getCards("h", card => !get.is.damageCard(card))
						.map(card => get.type2(card))
						.unique().length
				);
			},
		},
	},
	olzeguang: {
		audio: 2,
		usable: 1,
		trigger: {
			target: "useCardToTargeted",
		},
		filter(event, player) {
			return get.is.damageCard(event.card) && player.hasCards("he", card => player.canRecast(card));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard({
					prompt: get.prompt2(event.skill),
					position: "he",
					selectCard: Math.min(
						player.countCards("he", card => player.canRecast(card)),
						3
					),
					filterCard: (card, player) => player.canRecast(card),
					ai(card) {
						return 6 - get.value(card);
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const { cards } = event;
			await player.recast(cards);
			player.addTempSkill(event.name + "_give");
			player.markAuto(event.name + "_give", [[trigger, cards]]);
		},
		subSkill: {
			give: {
				charlotte: true,
				onremove: true,
				trigger: {
					global: "damageSource",
				},
				filter(event, player) {
					return player.getStorage("olzeguang_give").some(arr => arr[0].card == event.card && arr[1].someInD("d"));
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const cards = player.getStorage(event.name).find(arr => arr[0].card == trigger.card)?.[1];
					const toGive = cards.filterInD("d");
					const result = await player
						.chooseTarget({
							createDialog: ["泽光：你可以令一名角色获得这些牌", toGive, [dialog => dialog.buttons.forEach(i => i.style.setProperty("opacity", 1)), "handle"]],
							ai(target) {
								const { cards, player } = get.event();
								return get.attitude(player, target) * get.value(cards, target);
							},
						})
						.set("cards", toGive)
						.forResult();
					if (result.bool && result.targets?.length) {
						const {
							targets: [target],
						} = result;
						player.line(target);
						await target.gain({ cards: toGive, animate: "gain2" });
					}
				},
			},
		},
	},
	olchengen: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			const current = _status.currentPhase;
			return current?.countCards("h") <= player.countCards("h") && game.hasPlayer(target => player.canCompare(target));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return player.canCompare(target);
					},
					ai(target) {
						return -get.attitude(get.player(), target) / target.countCards("h");
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const result = await player.chooseToCompare(target).forResult();
			if (result.bool) {
				const cards = [result.player, result.target];
				while (cards.length) {
					if (!cards.some(card => get.position(card) == "d" && (player.hasUseTarget(card, void 0, false) || (get.info(card).notarget && lib.filter.cardEnabled(card, player))))) {
						break;
					}
					const result = await player
						.chooseCardButton({
							cards: cards.filterInD("d"),
							prompt: "承恩：请选择要使用的拼点牌",
							filter(button) {
								const card = button.link;
								const player = get.player();
								return player.hasUseTarget(card, void 0, false) || (get.info(card).notarget && lib.filter.cardEnabled(card, player));
							},
							ai(button) {
								return get.player().getUseValue(button.link);
							},
						})
						.forResult();
					const { links } = result;
					if (links?.length) {
						cards.remove(links[0]);
						await player.chooseUseTarget({ card: links[0], addCount: false });
					} else {
						break;
					}
				}
			} else {
				await target
					.chooseToUse({
						prompt: `承恩：是否对${get.translation(player)}使用一张【杀】`,
						filterCard(card, player, event) {
							if (get.itemtype(card) !== "card" || get.name(card) != "sha") {
								return false;
							}
							return lib.filter.filterCard.call(this, card, player, event);
						},
						filterTarget(card, player, target) {
							const { sourcex } = get.event();
							if (target != sourcex && !ui.selected.targets.includes(sourcex)) {
								return false;
							}
							return lib.filter.filterTarget.apply(this, arguments);
						},
						complexTarget: true,
					})
					.set("targetRequired", true)
					.set("complexSelect", true)
					.set("sourcex", player)
					.forResult();
			}
		},
	},
	//刘晔
	
	
	ol_piliche: {
		equipSkill: true,
		trigger: {
			source: "damageSource",
		},
		filter(event, player) {
			return event.player != player && event.player.countDiscardableCards(player, "hej") > 0;
		},
		check(event, player) {
			return get.effect(event.player, { name: "guohe_copy" }, player, player) > 0;
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await player.discardPlayerCard({ target, position: "hej", forced: true });
		},
	},
	//曹金玉
	
	
	
	//崔琰
	
	
	//吕玲绮
	
	
	//环淑君
	olhuanpei: {
		audio: 2,
		round: 1,
		enable: "chooseToUse",
		filter(event, player) {
			/*if (player.countCards("h") == player.hp) {
				return false;
			}*/
			return get.inpileVCardList(info => {
				if (info[0] !== "basic") {
					return false;
				}
				const card = new lib.element.VCard({ name: info[2], nature: info[3], isCard: true });
				return event.filterCard(card, player, event);
			}).length;
		},
		chooseButton: {
			dialog(event, player) {
				const list = get.inpileVCardList(info => {
					if (info[0] !== "basic") {
						return false;
					}
					const card = new lib.element.VCard({ name: info[2], nature: info[3], isCard: true });
					return event.filterCard(card, player, event);
				});
				const dialog = ui.create.dialog("环佩", [list, "vcard"], "hidden");
				dialog.direct = true;
				return dialog;
			},
			check(button) {
				const player = get.player(),
					card = new lib.element.VCard({ name: button.link[2], nature: button.link[3], isCard: true });
				let eff = _status.event.getParent().type == "phase" ? player.getUseValue(card) : 3;
				return eff + player.hp - player.countCards("h");
			},
			backup(links, player) {
				return {
					viewAs: {
						name: links[0][2],
						nature: links[0][3],
						suit: "none",
						number: null,
						isCard: true,
					},
					popname: true,
					ignoreMod: true,
					filterCard(card, player) {
						return player.countCards("h") > player.hp && lib.filter.cardDiscardable(card, player, "olhuanpei");
					},
					position: "h",
					selectCard() {
						const player = get.player(),
							num = player.countCards("h") - player.hp;
						if (num > 0) {
							return num;
						}
						return -1;
					},
					manualConfirm: true,
					check(card) {
						return 1 / Math.max(0.1, get.value(card));
					},
					async precontent(event, trigger, player) {
						player.logSkill("olhuanpei");
						const cards = event.result.cards;
						if (cards.length) {
							await player.modedDiscard(cards);
						} else {
							await player.drawTo(player.hp);
						}
						const { name, nature } = event.result.card;
						event.result.card = new lib.element.VCard({ name, nature, isCard: true });
						event.result.cards = [];
					},
				};
			},
			prompt(links, player) {
				const num = player.countCards("h") - player.hp;
				const str = num > 0 ? `弃置${get.cnNumber(num)}张手牌` : `摸${get.cnNumber(-num)}张牌`;
				return `${str}，然后视为使用一张${get.translation(links[0][3] || "")}${get.translation(links[0][2])}`;
			},
		},
		hiddenCard(player, name) {
			if (get.type(name) != "basic") {
				return false;
			}
			return player.countCards("h") != player.hp;
		},
		ai: {
			save: true,
			skillTagFilter(player, tag) {
				return player.countCards("h") != player.hp;
			},
			order: 3,
			result: {
				player(player, target) {
					if (_status.event.dying) {
						return get.attitude(player, _status.event.dying);
					}
					return 1;
				},
			},
		},
	},
	olwenyi: {
		audio: 2,
		trigger: { global: ["changeHpAfter"] },
		filter(event, player) {
			if (player.countMark("olwenyi_used") > player.countMark("olwenyi_limit")) {
				return false;
			}
			if (event.player.hp != 1 || event.changedHp == 0) {
				return false;
			}
			return player.hasUsableCard("tao", "use") || player.countCards("he", card => _status.connectMode || get.type(card) == "equip");
		},
		init(player, skill) {
			player.markSkill("olwenyi_limit");
		},
		onremove(player, skill) {
			player.unmarkSkill("olwenti_limit");
		},
		async cost(event, trigger, player) {
			const result = await player
				.chooseButton([
					get.prompt(event.skill, trigger.player),
					[
						[
							["tao", "对其使用一张桃"],
							["equip", "交给其一张装备令其使用之"],
						],
						"textbutton",
					],
				])
				.set("filterButton", button => {
					const player = get.player();
					if (button.link == "tao") {
						return player.hasUsableCard("tao", "use");
					}
					return player.countCards("he", card => get.type(card) == "equip");
				})
				.set("ai", button => {
					const { player, target } = get.event();
					if (button.link == "tao") {
						return get.effect(target, { name: "tao" }, player, player) > 0 ? 3 : 0;
					}
					return 0;
				})
				.set("target", trigger.player)
				.forResult();
			if (!result?.bool || !result.links?.length) {
				return;
			}
			const type = result.links[0];
			if (type == "tao") {
				const result = await player
					.chooseToUse({
						prompt: `温宜：是否对${get.translation(trigger.player)}使用一张桃？`,
						filterCard(card, player) {
							if (get.name(card) != "tao") {
								return false;
							}
							return lib.filter.cardEnabled(card, player, "forceEnable");
						},
						targetRequired: true,
						filterTarget(card, player, target) {
							card ??= get.card();
							if (target != get.event().sourcex) {
								return false;
							}
							return lib.filter.targetEnabled2(card, player, target);
						},
						sourcex: trigger.player,
					})
					.set("logSkill", [event.skill, trigger.player])
					.forResult();
				if (result?.bool) {
					event.result = {
						bool: true,
						targets: [trigger.player],
						skill_popup: false,
						cost_data: type,
					};
				}
				return;
			} else {
				event.result = await player
					.chooseCard(`温宜：是否交给${get.translation(trigger.player)}一张装备牌并令其使用之？`, "he")
					.set("filterCard", (card, player) => {
						return get.type(card, player) == "equip";
					})
					.set("ai", card => {
						const { player, sourcex } = get.event();
						return get.equipValue(card, sourcex) * get.sgnAttitude(player, sourcex);
					})
					.set("sourcex", trigger.player)
					.forResult();
			}
			event.result.targets = [trigger.player];
		},
		async content(event, trigger, player) {
			const {
				cards,
				targets: [target],
				cost_data,
			} = event;
			player.addSkill("olwenyi_used");
			player.addMark("olwenyi_used", 1, false);
			player.markSkill("olwenyi_limit");
			if (cost_data == "tao") {
				//await player.useResult(cost_data.result, event);
			} else {
				await player.give(cards, target);
				if (target.getCards("h").includes(cards[0]) && target.hasUseTarget(cards[0])) {
					await target.chooseUseTarget(cards[0], true);
				}
			}
			await target.link(false);
			await target.turnOver(false);
		},
		subSkill: {
			used: {
				charlotte: true,
				onremove(player, skill) {
					player.clearMark(skill, false);
					if (player.hasSkill("olwenyi", null, null, false)) {
						player.markSkill("olwenyi_limit");
					}
				},
			},
			limit: {
				intro: {
					markcount(storage, player) {
						const used = player.countMark("olwenyi_used"),
							max = player.countMark("olwenyi_limit") + 1;
						if (max > used) {
							return max - used;
						}
						return null;
					},
					content(storage, player) {
						const used = player.countMark("olwenyi_used"),
							max = player.countMark("olwenyi_limit") + 1;
						return `剩余可发动次数：${max - used}`;
					},
				},
			},
		},
	},
	olmiaoxin: {
		audio: 2,
		forced: true,
		trigger: {
			player: "damageEnd",
		},
		getIndex(event) {
			return event.num ?? 0;
		},
		async content(event, trigger, player) {
			const count = player.countMark("olwenyi_limit") + 1 - player.countMark("olwenyi_used");
			if (player.hasSkill("olwenyi", null, null, false) && count === 0) {
				player.addMark("olwenyi_limit", 1, false);
				game.log(player, "的", "#g【温宜】", "可发动次数+1");
				await player.draw();
			} else {
				await player.draw(2);
			}
		},
	},
	//孙鸢
	olsaying: {
		audio: 2,
		trigger: {
			player: "phaseUseBegin",
		},
		filter(event, player) {
			return game.hasPlayer(current => {
				return current != player && current.countGainableCards(player, "hej");
			});
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), (card, player, current) => {
					return current != player && current.countGainableCards(player, "hej");
				})
				.set("ai", target => {
					const player = get.player();
					let eff = get.effect(target, { name: "shunshou" }, player, player);
					if (get.attitude(target, player) < 0 && target.inRange(player)) {
						let num = target.countCards("h") / 4;
						eff += get.effect(player, { name: "sha" }, target, player) * num;
					}
					return eff;
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			await player.gainPlayerCard(target, "hej", true);
			if (target.inRange(player)) {
				await target
					.chooseToUse(
						function (card, player, event) {
							if (get.name(card) != "sha") {
								return false;
							}
							return lib.filter.filterCard.apply(this, arguments);
						},
						"飒影：是否对" + get.translation(player) + "使用一张杀？"
					)
					.set("targetRequired", true)
					.set("complexTarget", true)
					.set("filterTarget", function (card, player, target) {
						const { sourcex: source } = get.event();
						if (target != source && !ui.selected.targets.includes(source)) {
							return false;
						}
						return lib.filter.filterTarget.apply(this, arguments);
					})
					.set("sourcex", player);
			} else {
				const name = event.name;
				player.markAuto(name, target);
				player.addTip(`${name}_${target.playerid}`, `飒影 ${get.translation(target)}`);
				target.addTip(`${name}_${player.playerid}`, `飒影 ${get.translation(player)}`);
				player
					.when({
						global: "roundStart",
					})
					.assign({
						mod: {
							inRange(player, target) {
								if (player.getStorage("olsaying").includes(target)) {
									return true;
								}
							},
							inRangeOf(target, player) {
								if (player.getStorage("olsaying").includes(target)) {
									return true;
								}
							},
						},
					})
					.step(async (event, trigger, player) => {
						player?.unmarkAuto(name, target);
						player?.removeTip(`${name}_${target.playerid}`);
						target?.removeTip(`${name}_${player.playerid}`);
					});
			}
		},
	},
	oltongxin: {
		audio: 2,
		trigger: {
			player: "damageEnd",
			source: "damageSource",
		},
		filter(event, player, name) {
			if (player.getStorage("oltongxin_used").includes(name)) {
				return false;
			}
			if ([event.player, event.source].some(target => !target?.isIn())) {
				return false;
			}
			return event.player.countCards("he") > event.player.getDamagedHp();
		},
		async cost(event, trigger, player) {
			const target = trigger.player;
			const result = await player
				.discardPlayerCard(target, "he", target.getDamagedHp() + 1)
				.set("prompt", get.prompt2(event.skill, target))
				.set("ai", button => {
					const { player, owner, damager } = get.event(),
						card = button.link;
					if (get.damageEffect(damager, player, player) < 0) {
						return 0;
					}
					if (player != owner && !player.hasSkillTag("viewHandcard", null, owner, true) && get.position(card) == "h") {
						return Math.random() + 4;
					}
					if (player == owner) {
						return card.name == "sha" ? 10 : 7 - get.value(card);
					}
					return 8 - get.value(card);
				})
				.set("chooseonly", true)
				.set("owner", target)
				.set("damager", trigger.source)
				.forResult();
			if (result.bool) {
				event.result = {
					bool: true,
					targets: [target],
					cost_data: result.links,
				};
			}
		},
		async content(event, trigger, player) {
			player.addTempSkill("oltongxin_used");
			player.markAuto("oltongxin_used", event.triggername);
			const {
				targets: [target],
				cost_data: cards,
			} = event;
			const { cards: discards } = await target.modedDiscard(cards, player).forResult();
			player.line(trigger.source);
			await trigger.source.damage(player);
			if (discards.filter(card => get.name(card) == "sha")?.someInD("od")) {
				const next = player.gain(discards.filter(card => get.name(card) == "sha").filterInD("od"), "gain2");
				next.gaintag.add(event.name);
				await next;
			}
		},
		init(player) {
			player.addSkill("oltongxin_limit");
		},
		subSkill: {
			limit: {
				onremove(player, skill) {
					player.removeGaintag("oltongxin");
				},
				charlotte: true,
				mod: {
					cardUsable(card, player) {
						if (get.number(card) === "unsure" || card.cards?.some(card => card.hasGaintag("oltongxin"))) {
							return Infinity;
						}
					},
				},
				inherit: "nocount",
				filter(event, player) {
					return (
						event.addCount !== false &&
						player.hasHistory("lose", evt => {
							return (evt.relatedEvent || evt.getParent()) == event && Object.values(evt.gaintag_map).flat().includes("oltongxin");
						})
					);
				},
			},
			used: {
				charlotte: true,
				onremove: true,
			},
		},
	},
	//Ol樊氏
	
	
	//OL桥公
	
	
	
	//OL三娘
	//苦命打工人~强烈谴责会长牢萌！！！
	
	
	
	//OL蔡贞姬
	
	
	//OL张曼成
	
	
	//OL管亥
	
	
	//OL杨阜
	
	
	//OL李丰
	
	
	//OL猴子
	
	
	//OL裴元绍
	
	//赵忠
	olpengbi: {
		audio: 2,
		trigger: { player: "phaseBegin" },
		filter(event, player) {
			if (get.info("olpengbi").derivation.every(i => player.hasSkill(i, null, false, false))) {
				return false;
			}
			return player.phaseNumber === 1;
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			let skills = get.info(event.name).derivation.slice();
			const list = skills.filter(i => !player.hasSkill(i, null, false, false));
			const skill =
				list.length > 1
					? (
							await player
								.chooseControl(list)
								.set(
									"choiceList",
									list.map(i => {
										return '<div class="skill">【' + get.translation(lib.translate[i + "_ab"] || get.translation(i).slice(0, 2)) + "】</div><div>" + get.skillInfoTranslation(i, player, false) + "</div>";
									})
								)
								.set("displayIndex", false)
								.set("prompt", get.translation(event.name) + "：请选择你要获得的技能")
								.set("ai", () => get.rand(0, 1))
								.forResult()
						).control
					: list[0];
			if (skill) {
				await player.addSkills(skill);
				skills.remove(skill);
				const skill2 = skills[0];
				if (game.hasPlayer(target => target !== player && !target.hasSkill(skill2, null, false, false))) {
					const [target] =
						(
							await player
								.chooseTarget(
									"是否令一名其他角色获得〖" + get.translation(skill2) + "〗",
									(card, player, target) => {
										return target !== player && !target.hasSkill(get.event().skill, null, false, false);
									},
									'<div class="text center">' + lib.translate[skill2 + "_info"] + "</div>"
								)
								.set("skill", skill2)
								.set("ai", target => {
									const player = get.player();
									if (player.identity === "nei") {
										return 0;
									}
									return get.attitude(player, target);
								})
								.forResult()
						).targets ?? [];
					if (target) {
						player.line(target);
						await target.addSkills(skill2);
					}
				}
			}
		},
		derivation: ["olyintian", "olbiri"],
	},
	olyintian: {
		audio: 1,
		trigger: { global: "recoverEnd" },
		filter(event, player) {
			if (player.hasSkill("olyintian_effect")) {
				return false;
			}
			return (
				game
					.getGlobalHistory("changeHp", evt => evt.getParent().name === "recover")
					.map(evt => evt.getParent())
					.indexOf(event) === 0
			);
		},
		forced: true,
		async content(event, trigger, player) {
			player.addSkill(`${event.name}_effect`);
		},
		subSkill: {
			effect: {
				charlotte: true,
				mark: true,
				intro: { content: "下次造成的伤害+1" },
				trigger: { source: "damageBegin1" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					player.removeSkill(event.name);
					trigger.num++;
				},
			},
		},
	},
	olbiri: {
		audio: 1,
		trigger: { global: ["gainAfter", "loseAsyncAfter"] },
		filter(event, player) {
			return (
				game
					.getGlobalHistory("everything", evt => {
						if (!evt.name || !["gain", "loseAsync"].includes(evt.name)) {
							return false;
						}
						if (evt.type === "draw" || evt.getParent().name === "draw") {
							return false;
						}
						return game.hasPlayer2(current => (evt.getg?.(current) ?? []).length > 0);
					})
					.indexOf(event) === 0
			);
		},
		forced: true,
		async content(event, trigger, player) {
			player.draw();
		},
	},
	oldici: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(target => get.info("oldici").filterTarget(null, player, target));
		},
		filterTarget(card, player, target) {
			return target.countCards("h") && target !== player;
		},
		usable: 1,
		async content(event, trigger, player) {
			const target = event.target;
			await target.chooseToGive(player, "h", true);
			await target.recover();
			await target.link(false);
			const targets = [target.getPrevious(), target.getNext()].unique();
			if (targets.length) {
				const func = async target => {
					if (target?.isIn()) {
						await target.link(true);
					}
				};
				await game.doAsyncInOrder(targets, func);
			}
			target.addSkill("oldici_effect");
			target.markAuto("oldici_effect", [player]);
		},
		ai: {
			order: 7,
			result: {
				player(player, target) {
					const targets = [target.getPrevious(), target.getNext()].filter(current => current?.isIn() && !current.isLinked()).unique();
					let num = target.isLinked() ? get.effect(target, { name: "tiesuo" }, player, player) : 0;
					if (targets.length) {
						for (const current of targets) {
							num += get.effect(current, { name: "tiesuo" }, player, player);
							const goon = current.getStorage("oldici_effect").includes(player);
							const max = Math.max(...[get.damageEffect(current, player, player, "thunder"), get.effect(current, { name: "shunshou_copy", position: "h" }, player, player)].concat(goon ? [] : [0]));
							num += max * (goon ? 1 : 0.2);
						}
					}
					return num + get.effect(target, { name: "shunshou_copy", position: "h" }, player, player) + get.recoverEffect(target, player, player);
				},
			},
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove: true,
				intro: { content: "下次进入连环状态后，交给$一张手牌或受到$对你造成的1点雷属性伤害" },
				trigger: { player: "linkAfter" },
				getIndex(event, player) {
					return player.getStorage("oldici_effect").sortBySeat();
				},
				filter(event, player, name, target) {
					if (!player.isLinked()) {
						return false;
					}
					if (!target?.isIn()) {
						if (target) {
							player.unmarkAuto("oldici_effect", target);
						}
						return false;
					}
					return true;
				},
				forced: true,
				logTarget: (event, player, name, target) => target,
				async content(event, trigger, player) {
					const target = event.targets[0],
						str = get.translation(target);
					player.unmarkAuto("oldici_effect", target);
					const { bool } = await player
						.chooseToGive(target, "h", "交给" + str + "一张手牌，或受到" + str + "对你造成的1点雷属性伤害")
						.set("ai", card => {
							const { player, target } = get.event();
							return 7 - get.value(card) - get.damageEffect(player, target, player, "thunder");
						})
						.set("target", target)
						.forResult();
					if (!bool) {
						await player.damage(1, target, "thunder");
					}
				},
			},
		},
	},
	//OL曹笨
	
	//OL吴景
	
	//OL杨奉
	
	
	old_oljiawei: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			if (!player.storage.old_oljiawei_targets) {
				return false;
			}
			return player.countCards("h") > 0;
		},
		direct: true,
		async content(event, trigger, player) {
			const next = player.chooseToUse();
			next.set("targets", player.getStorage("old_oljiawei_targets"));
			next.set("openskilldialog", get.prompt2("old_oljiawei"));
			next.set("norestore", true);
			next.set("_backupevent", "old_oljiawei_backup");
			next.set("custom", {
				add: {},
				replace: { window() {} },
			});
			next.backup("old_oljiawei_backup");
			await next;
		},
		group: ["old_oljiawei_check", "old_oljiawei_round"],
		subSkill: {
			round: {
				audio: "old_oljiawei",
				trigger: { global: "damageSource" },
				filter(event, player) {
					return event.getParent(4).name == "old_oljiawei";
				},
				round: 1,
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget()
						.set("prompt", `是否令你${player == _status.currentPhase ? `` : `或${get.translation(_status.currentPhase)}`}将手牌摸至手牌上限？（至多摸至5）`)
						.set("filterTarget", function (_, player, target) {
							return [_status.currentPhase, player].includes(target);
						})
						.set("ai", function (target) {
							if (target.countCards("h") == 5 || target.countCards("h") == target.getHandcardLimit()) {
								return 0;
							}
							if (target.hasSkillTag("nogain")) {
								return 0;
							}
							return get.attitude(get.player(), target);
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					await target.drawTo(Math.min(5, target.getHandcardLimit()));
				},
			},
			targets: {
				charlotte: true,
				onremove: true,
			},
			check: {
				trigger: {
					global: "shaMiss",
				},
				silent: true,
				async content(event, trigger, player) {
					player.addTempSkill("old_oljiawei_targets");
					player.markAuto("old_oljiawei_targets", [trigger.target]);
				},
			},
			backup: {
				audio: "old_oljiawei",
				filterCard(card) {
					return get.itemtype(card) == "card";
				},
				position: "hs",
				selectCard: [1, Infinity],
				viewAs: {
					name: "juedou",
				},
				filterTarget(card, player, target) {
					return _status.event.targets && _status.event.targets.includes(target) && lib.filter.filterTarget.apply(this, arguments);
				},
				prompt: "将任意张手牌当决斗使用",
				check(card) {
					return 7 - get.value(card);
				},
				allowChooseAll: true,
			},
		},
	},
	//OL袁涣
	
	
	//SP刘备
	spolxudai: {
		audio: 2,
		limited: true,
		trigger: { player: ["useCard", "respond", "damageEnd"] },
		filter(event, player) {
			if (!game.hasPlayer(current => current != player && !current.hasSkill("spolzhujiu", null, null, false))) {
				return false;
			}
			return event.name == "damage" || event.respondTo;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), (card, player, target) => {
					return target != player && !target.hasSkill("spolzhujiu", null, null, false);
				})
				.set("ai", target => {
					return get.attitude(get.player(), target);
				})
				.forResult();
		},
		skillAnimation: true,
		animationColor: "thunder",
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			const {
				targets: [target],
			} = event;
			await target.addSkills("spolzhujiu");
		},
		derivation: "spolzhujiu",
	},
	spolzhujiu: {
		audio: 2,
		onChooseToUse(event) {
			if (!game.online && !event.spolzhujiu) {
				event.set("spolzhujiu", event.player.getHistory("useCard", evt => get.name(evt.card) == "jiu").length + 1);
			}
		},
		enable: "chooseToUse",
		viewAs: {
			name: "jiu",
		},
		position: "hes",
		filter(event, player) {
			const num = event.spolzhujiu;
			return typeof num == "number" && player.countCards("hes") >= num;
		},
		filterCard: true,
		selectCard() {
			const num = get.event().spolzhujiu;
			return [num, Infinity];
		},
		log: false,
		allowChooseAll: true,
		async precontent(event, trigger, player) {
			player.logSkill("spolzhujiu");
			if (event.result.cards?.some(i => get.suit(i) !== "club")) {
				player.tempBanSkill("spolzhujiu");
			}
		},
		check(card) {
			const player = get.player();
			if (game.hasPlayer(current => current.hasSkill("spoljinglei") && !current.storage.counttrigger?.spoljinglei && get.attitude(current, player) > 0 && current.getHp() > 1)) {
				if (get.position(card) !== "h") {
					return -get.value(card);
				}
				return 10 - ui.selected.cards.length - get.value(card);
			}
			const num = get.event().spolzhujiu;
			if (typeof num == "number" && ui.selected.cards.length >= num) {
				return 0;
			}
			return 6 - get.value(card);
		},
		ai: {
			save: true,
			order(item, player) {
				if (get.event().dying) {
					return 9;
				}
				if (game.hasPlayer(current => current.hasSkill("spoljinglei") && !current.storage.counttrigger?.spoljinglei && get.attitude(current, player) > 0 && current.getHp() > 1)) {
					return get.order({ name: "sha" }) + 0.2;
				}
				return get.order({ name: "jiu" }) + 0.1;
			},
			nokeep: true,
			skillTagFilter(player, tag, arg) {
				if (tag === "nokeep") {
					return (!arg || (arg?.card && get.name(arg.card) === "tao")) && get.event()?.type === "phase" && game.hasPlayer(current => current.hasSkill("spoljinglei") && !current.storage.counttrigger?.spoljinglei && get.attitude(current, player) > 0 && current.getHp() > 1) && player.hasCard(card => get.name(card) !== "tao", "h");
				}
			},
		},
	},
	spoljinglei: {
		audio: 2,
		trigger: { global: "useCardAfter" },
		usable: 1,
		filter(event, player) {
			return event.card.name === "jiu" && !game.hasPlayer(current => current.isDying());
		},
		check(event, player) {
			if (get.damageEffect(player, player, player, "thunder") > 0) {
				return true;
			}
			return (
				Math.max(
					...[0].concat(
						game
							.filterPlayer(target => {
								return target.hasSkill("spolzhujiu", null, null, false);
							})
							.map(target => {
								return get.info("spoljinglei").getEffect(player, target);
							})
					)
				) > 0
			);
		},
		async content(event, trigger, player) {
			await player.damage("thunder", "nosource");
			if (!player.isIn() || !game.hasPlayer(target => target.hasSkill("spolzhujiu", null, null, false))) {
				return;
			}
			const result = await player
				.chooseTarget(
					"惊雷：请选择一名拥有〖煮酒〗的角色",
					(card, player, target) => {
						return target.hasSkill("spolzhujiu", null, null, false);
					},
					true
				)
				.set("prompt2", "令其将手牌调整至体力上限（至多摸至5），然后若该角色不为你：其须将以此法弃置的牌交给你")
				.set("ai", target => get.info("spoljinglei").getEffect(get.player(), target))
				.forResult();
			const target = result.targets?.[0];
			if (!target) {
				return;
			}
			const num = target.maxHp - target.countCards("h");
			if (num === 0) {
				return;
			}
			if (num > 0) {
				await target.drawTo(Math.min(target.maxHp, 5));
			} else {
				const num = Math.min(
					target.countCards("h") - target.maxHp,
					target.countCards("h", card => lib.filter.cardDiscardable(card, target))
				);
				if (num === 0) {
					return;
				}
				const result = await target.chooseToDiscard(num, true, "allowChooseAll").forResult();
				if (player != target && result?.cards?.someInD("d")) {
					await player.gain(result.cards.filterInD("d"), "gain2").set("giver", target);
				}
			}
		},
		getEffect(player, target) {
			if (player.countCards("hs", card => player.canSaveCard(card, player)) < 2 - player.hp) {
				return 0;
			}
			const draw = Math.min(5, target.maxHp) - target.countCards("h");
			const eff1 = get.damageEffect(player, player, player, "thunder");
			if (draw > 0) {
				return get.effect(target, { name: "draw" }, player, player) * draw + eff1;
			}
			if (draw < -1) {
				return get.effect(target, { name: "guohe_copy", position: "h" }, player, player) * Math.sqrt(Math.min(target.countDiscardableCards(target, "h"), -draw)) + eff1;
			}
			return 0;
		},
		ai: { combo: "spolzhujiu" },
	},
	//OL刘璋
	
	
	//OL陶谦
	
	
	
	//OL薛灵芸
	
	
	//OL郭照
	
	
	//OL秦朗
	
	//OL武庙第一人
	
	//OL南华老仙
	
	
	
	//SP曹操
	
	
	spolzhubei: {
		audio: 2,
		enable: "phaseUse",
		onChooseToUse(event) {
			if (!game.online && !event.spolzhubei_num) {
				event.set("spolzhubei_num", 1 + game.getGlobalHistory("everything", evt => evt.name === "useCard" && get.type(evt.card) === "basic").length);
			}
		},
		filter(event, player) {
			if (player.getStorage("spolzhubei_used").length > 1) {
				return false;
			}
			return game.hasPlayer(current => get.info("spolzhubei").filterTarget(null, player, current));
		},
		filterTarget(card, player, target) {
			return player != target;
		},
		prompt(event, player) {
			if (event.spolzhubei_num) {
				return `出牌阶段各限一次，你可以令一名其他角色将至少${get.cnNumber(event.spolzhubei_num)}张牌当作无距离和任何次数限制的【杀】或【决斗】对你使用。`;
			}
			return "出牌阶段各限一次，你可以令一名其他角色将至少X张牌当作无距离和任何次数限制的【杀】或【决斗】对你使用（X为本回合所有角色本回合使用基本牌的次数+1）。";
		},
		async content(event, trigger, player) {
			const { target } = event,
				num = event.getParent(2).spolzhubei_num;
			const list = get.inpileVCardList(info => {
				if (!["sha", "juedou"].includes(info[2]) || info[3]) {
					return false;
				}
				return !player.getStorage("spolzhubei_used").includes(info[2]);
			});
			if (!list.length) {
				return;
			}
			const links =
				list.length == 1
					? list
					: (
							await target
								.chooseButton([`请选择要对${get.translation(player)}使用的牌`, [list, "vcard"]], true)
								.set("ai", button => {
									const player = get.player(),
										target = get.event().getParent().player,
										{ link } = button;
									return get.effect(target, { name: link[2] }, player, player);
								})
								.forResult()
						).links;
			if (!links?.length) {
				return;
			}
			const viewAs = { name: links[0][2] };
			player.addTempSkill("spolzhubei_used", "phaseUseAfter");
			player.markAuto("spolzhubei_used", [viewAs.name]);
			const count = target.countCards("hes", cardx => target.canUse(get.autoViewAs({ name: viewAs.name }, [cardx]), player, false));
			if (count >= num) {
				game.broadcastAll(
					(viewAs, num) => {
						lib.skill.spolzhubei_backup.viewAs = viewAs;
						lib.skill.spolzhubei_backup.selectCard = [num, Infinity];
					},
					viewAs,
					num
				);
				const next = target.chooseToUse();
				next.set("openskilldialog", `逐北：将至少${get.cnNumber(num)}张牌当作${get.translation(viewAs.name)}对${get.translation(player)}使用`);
				next.set("norestore", true);
				next.set("_backupevent", "spolzhubei_backup");
				next.set("custom", {
					add: {},
					replace: { window() {} },
				});
				next.backup("spolzhubei_backup");
				next.set("targetRequired", true);
				next.set("complexSelect", true);
				next.set("complexTarget", true);
				next.set("filterTarget", function (card, player, target) {
					if (target != _status.event.sourcex && !ui.selected.targets.includes(_status.event.sourcex)) {
						return false;
					}
					return lib.filter.targetEnabled.apply(this, arguments);
				});
				next.set("sourcex", player);
				next.set("addCount", false);
				next.set("forced", true);
				player
					.when({ player: "damageEnd" })
					.filter(evt => evt.getParent(4) == event && evt.cards.someInD())
					.step(async (event, trigger, player) => {
						await player.gain(trigger.cards.filterInD(), "gain2");
					});
				player
					.when({ global: "useCardAfter" })
					.filter(evt => evt.getParent(2) == event && !player.hasHistory("damage", evtx => evtx.card == evt.card) && (player.isDamaged() || (evt.player.isIn() && [player, evt.player].some(current => current.countCards("h")))))
					.step(async () => {
						await player.recover();
						if (target.isIn() && [player, target].some(current => current.countCards("h"))) {
							const { bool } = await player
								.chooseBool(`逐北`, `与${get.translation(target)}交换手牌？`)
								.set("choice", get.attitude(player, target) > 0 || player.countCards("h") < target.countCards("h"))
								.forResult();
							if (bool) {
								await player.swapHandcards(target);
							}
						}
					});
				await next;
			} else {
				await player.recover();
				if (target.isIn() && [player, target].some(current => current.countCards("h"))) {
					const { bool } = await player
						.chooseBool(`逐北`, `与${get.translation(target)}交换手牌？`)
						.set("choice", get.attitude(player, target) > 0 || player.countCards("h") < target.countCards("h"))
						.forResult();
					if (bool) {
						await player.swapHandcards(target);
					}
				}
			}
		},
		ai: {
			order: 2,
			result: {
				player(player, target, cardx) {
					return (
						1 +
						Math.max.apply(
							Math,
							["sha", "juedou"].filter(name => !player.getStorage("spolzhubei_used").includes(name) && target.canUse(get.autoViewAs({ name: name }, [cardx]), player, false)).map(name => get.effect(player, { name: name }, target, player))
						)
					);
				},
			},
		},
		subSkill: {
			used: {
				charlotte: true,
				onremove: true,
			},
			backup: {
				filterCard(card, player) {
					return get.itemtype(card) == "card";
				},
				position: "hes",
				ai1(card) {
					if (ui.selected.cards.length) {
						return 0;
					}
					return 5 - get.value(card);
				},
				log: false,
				allowChooseAll: true,
			},
		},
	},
	//董翓
	
	
	
	//韩馥
	
	
	//牛辅
	
	
	//成公英
	olkuangxiang: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return game.hasPlayer(target => target.countCards("h") !== 4);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.countCards("h") !== 4;
					},
					ai(target) {
						const att = get.attitude(get.player(), target);
						const num = target.countCards("h");
						if (num > 4) {
							return -att * (num - 4);
						}
						return att * Math.max(0, 4 - target.countCards("h"));
					},
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			const num = target.countCards("h");
			if (num > 4) {
				await target.chooseToDiscard("h", num - 4, true, "allowChooseAll");
			} else {
				const cards = (await target.draw(4 - num).forResult()).cards;
				if (Array.isArray(cards) && cards.length) {
					const black = cards.filter(card => get.color(card) === "black");
					const red = cards.filter(card => get.color(card) === "red").length;
					if (black.length) {
						target.addSkill("olkuangxiang_effect");
						target.addGaintag(black, "olkuangxiang_effect");
					}
					if (red > 0) {
						target.addSkill("olkuangxiang_buff");
						target.addMark("olkuangxiang_buff", red, false);
					}
				}
			}
		},
		subSkill: {
			effect: {
				charlotte: true,
				trigger: { source: "damageBegin1" },
				filter(event, player) {
					if (!event.card) {
						return false;
					}
					const evt = event.getParent("useCard");
					if (!evt || evt.card !== event.card || evt.cards?.length !== 1) {
						return false;
					}
					return player.hasHistory("lose", evtx => (evtx.relatedEvent || evtx.getParent()) === evt && Object.keys(evtx.gaintag_map).some(i => evtx.gaintag_map[i].includes("olkuangxiang_effect")));
				},
				forced: true,
				logTarget: "player",
				async content(event, trigger, player) {
					trigger.num++;
				},
			},
			buff: {
				charlotte: true,
				onremove: true,
				intro: { content: "下个摸牌阶段少摸#张牌" },
				trigger: { player: "phaseDrawBegin1" },
				filter(event, player) {
					return !event.numFixed;
				},
				forced: true,
				async content(event, trigger, player) {
					trigger.num -= player.countMark(event.name);
					player.removeSkill(event.name);
				},
			},
		},
	},
	//王匡
	olrenxia: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		chooseButton: {
			dialog(event, player) {
				var dialog = ui.create.dialog("任侠：请选择一项", "hidden");
				dialog.add([
					[
						["discard", "重复弃置两张牌，直至手牌中没有【杀】或伤害类锦囊牌"],
						["draw", "重复摸两张牌，直至手牌中有【杀】或伤害类锦囊牌"],
					],
					"textbutton",
				]);
				return dialog;
			},
			filter(button, player) {
				if (button.link == "discard") {
					return player.hasCard(card => {
						if (!lib.filter.cardDiscardable(card, player, "renxia_discard")) {
							return false;
						}
						return card.name == "sha" || (get.type(card) == "trick" && get.tag(card, "damage") && get.type(card) != "delay");
					}, "he");
				}
				return true;
			},
			check(button) {
				const player = get.player();
				if (button.link == "discard") {
					return 2;
				}
				let bool = card => get.type(card) == "trick" && get.tag(card, "damage") && get.type(card) != "delay";
				if (player.countCards("h", "sha") > 1 && player.countCards("h", bool) > 1) {
					return 1;
				}
				return 3;
			},
			backup(links) {
				return get.copy(lib.skill["olrenxia_" + links[0]]);
			},
		},
		subSkill: {
			backup: { audio: "olrenxia" },
			discard: {
				audio: "olrenxia",
				async content(event, trigger, player) {
					while (true) {
						if (
							player.hasCard(card => {
								if (!lib.filter.cardDiscardable(card, player, "renxia_discard")) {
									return false;
								}
								return card.name == "sha" || (get.type(card) == "trick" && get.tag(card, "damage") && get.type(card) != "delay");
							}, "he")
						) {
							await player.chooseToDiscard(2, "he", true).set("ai", card => {
								let player = get.player();
								let bool = card => get.type(card) == "trick" && get.tag(card, "damage") && get.type(card) != "delay";
								if (card.name == "sha" || bool(card)) {
									return 10 - get.value(card);
								}
								return 5 - get.value(card);
							});
						} else {
							break;
						}
					}
					const evt = event.getParent("phaseUse", true);
					if (!evt || event.name == "renxia_discard") {
						return;
					}
					player
						.when("phaseUseEnd")
						.filter(evtx => evtx == evt)
						.step(async () => {
							const next = game.createEvent("renxia_draw", false);
							next.player = player;
							next.setContent(lib.skill.olrenxia_draw.content);
						});
				},
			},
			draw: {
				audio: "olrenxia",
				async content(event, trigger, player) {
					while (true) {
						await player.draw(2);
						if (player.hasCard(card => card.name == "sha" || (get.type(card) == "trick" && get.tag(card, "damage") > 0), "h")) {
							break;
						}
					}
					const evt = event.getParent("phaseUse", true);
					if (!evt || event.name == "renxia_draw") {
						return;
					}
					player
						.when("phaseUseEnd")
						.filter(evtx => evtx == evt)
						.step(async () => {
							const next = game.createEvent("renxia_discard", false);
							next.player = player;
							next.setContent(lib.skill.olrenxia_discard.content);
						});
				},
			},
		},
		ai: {
			order: 1,
			result: { player: 1 },
		},
	},
	//桥玄
	
	
	//孔淑
	leiluan: {
		audio: 2,
		onChooseToUse(event) {
			if (!game.online && !event.leiluan) {
				const player = event.player;
				let basic = lib.inpile.filter(i => get.type(i) == "basic");
				player.getRoundHistory("useCard", evt => {
					if (get.type(evt.card) == "basic") {
						basic.remove(evt.card.name);
					}
				});
				event.set("leiluan", [basic, lib.skill.leiluan.getNum()]);
			}
		},
		getNum() {
			return Math.max(
				1,
				game.countPlayer(current => current.isLinked())
			);
		},
		enable: "chooseToUse",
		filter(event, player) {
			if (!event.leiluan || player.countCards("hes") < event.leiluan[1] || event.type == "wuxie") {
				return false;
			}
			return get
				.inpileVCardList(info => {
					const name = info[2],
						type = get.type(name);
					return type == "basic" && event.leiluan[0].includes(name);
				})
				.some(card => {
					return event.filterCard({ name: card[2], nature: card[3] }, player, event);
				});
		},
		chooseButton: {
			dialog(event, player) {
				const list = get
					.inpileVCardList(info => {
						const name = info[2],
							type = get.type(name);
						return type == "basic" && event.leiluan[0].includes(name);
					})
					.filter(card => {
						return event.filterCard({ name: card[2], nature: card[3] }, player, event);
					});
				return ui.create.dialog("累卵", [list, "vcard"]);
			},
			check(button) {
				if (get.event().getParent().type != "phase") {
					return 1;
				}
				return get.player().getUseValue({ name: button.link[2], nature: button.link[3] });
			},
			backup(links, player) {
				return {
					audio: "leiluan",
					filterCard: true,
					selectCard: get.event().leiluan[1],
					check(card) {
						return 1 / (get.value(card) || 0.5);
					},
					viewAs: {
						name: links[0][2],
						nature: links[0][3],
					},
					position: "hes",
					popname: true,
					allowChooseAll: true,
					async precontent(event, trigger, player) {
						player.addTempSkill("leiluan_effect");
					},
				};
			},
			prompt(links) {
				return "将" + get.cnNumber(get.event().leiluan[1]) + "张牌当作" + (get.translation(links[0][3]) || "") + "【" + get.translation(links[0][2]) + "】使用";
			},
		},
		hiddenCard(player, name) {
			if (player.getStat("skill").leiluan) {
				return false;
			}
			let basic = lib.inpile.filter(i => get.type(i) == "basic");
			player.getRoundHistory("useCard", evt => {
				if (get.type(evt.card) == "basic") {
					basic.remove(evt.card.name);
				}
			});
			const num = lib.skill.leiluan.getNum();
			return basic.includes(name) && player.countCards("hes") >= num;
		},
		ai: {
			order(item, player) {
				if (player && get.event().type == "phase") {
					let list = get
						.inpileVCardList(info => {
							return get.info("leiluan").hiddenCard(player, info[2]);
						})
						.map(card => {
							return { name: card[2], nature: card[3] };
						})
						.filter(card => player.getUseValue(card, true, true) > 0);
					if (!list.length) {
						return 0;
					}
					list.sort((a, b) => {
						return player.getUseValue(b, true, true) - player.getUseValue(a, true, true);
					});
					return get.order(list[0], player) * 1.01;
				}
				return 0.001;
			},
			respondSha: true,
			respondShan: true,
			skillTagFilter(player, tag, arg) {
				if (arg === "respond") {
					return false;
				}
				const name = tag == "respondSha" ? "sha" : "shan";
				return get.info("leiluan").hiddenCard(player, name);
			},
			result: {
				player: 1,
			},
		},
		subSkill: {
			backup: {},
			effect: {
				trigger: {
					player: "loseAfter",
					global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				charlotte: true,
				forced: true,
				locked: false,
				popup: false,
				filter(event, player) {
					if (event.getParent().skill !== "leiluan_backup" || player.countCards("h")) {
						return false;
					}
					const evt = event.getl(player);
					return evt && evt.player === player && evt.hs && evt.hs.length;
				},
				async content(event, trigger, player) {
					await player.draw(2);
					let cards = get.discarded().filter(c => get.type(c) === "trick");
					if (cards?.length) {
						const result = await player
							.chooseButton(["累卵：获得一张普通锦囊牌", cards], true)
							.set("ai", button => get.buttonValue(button))
							.forResult();
						if (result?.bool && result?.links?.length) {
							await player.gain(result.links, "gain2");
						}
					}
					player.tempBanSkill("leiluan", { player: "damageEnd" });
				},
			},
		},
	},
	fuchao: {
		audio: 2,
		trigger: {
			player: "useCardAfter",
			global: "roundEnd",
		},
		filter(event, player) {
			if (event.name == "useCard") {
				return _status.currentPhase?.isIn() && !_status.currentPhase.isLinked() && get.type(event.card) === "basic";
			}
			return true;
		},
		forced: true,
		logTarget(event, player) {
			if (event.name == "useCard") {
				return _status.currentPhase;
			}
			return game.filterPlayer(current => current.isLinked() || current === player).sortBySeat();
		},
		async content(event, trigger, player) {
			if (trigger.name === "useCard") {
				await _status.currentPhase.link(true);
			} else {
				await game.asyncDraw([player].concat(game.filterPlayer(current => current.isLinked()).sortBySeat()));
				if (game.hasPlayer(current => current.isLinked())) {
					const num = lib.skill.leiluan.getNum();
					for (const target of game.filterPlayer(current => current.isLinked()).sortBySeat()) {
						if (!target.isIn() || !target.countDiscardableCards(target, "he")) {
							continue;
						}
						await target.chooseToDiscard(num, "he", true);
					}
				}
			}
		},
	},
	olleiluan: {
		audio: "leiluan",
		onChooseToUse(event) {
			if (!game.online && !event.olleiluan) {
				const player = event.player;
				let basic = lib.inpile.filter(i => get.type(i) == "basic");
				player.getRoundHistory("useCard", evt => {
					if (get.type(evt.card) == "basic") {
						basic.remove(evt.card.name);
					}
				});
				event.set("olleiluan", [basic, lib.skill.olleiluan.getNum(player)]);
			}
		},
		getNum(player) {
			let i = 0,
				num = 0,
				keep = true;
			while (i < game.roundNumber) {
				if (player.getRoundHistory("useSkill", evt => evt.skill == "olleiluan_backup" || evt.skill == "olleiluan_effect", i).length > 0) {
					keep = false;
					num++;
				} else if (!keep) {
					break;
				}
				i++;
			}
			return Math.max(1, num);
		},
		enable: "chooseToUse",
		filter(event, player) {
			if (!event.olleiluan || player.countCards("hes") < event.olleiluan[1] || event.type == "wuxie") {
				return false;
			}
			return get
				.inpileVCardList(info => {
					const name = info[2],
						type = get.type(name);
					return type == "basic" && event.olleiluan[0].includes(name);
				})
				.some(card => {
					return event.filterCard({ name: card[2], nature: card[3] }, player, event);
				});
		},
		usable: 1,
		chooseButton: {
			dialog(event, player) {
				const list = get
					.inpileVCardList(info => {
						const name = info[2],
							type = get.type(name);
						return type == "basic" && event.olleiluan[0].includes(name);
					})
					.filter(card => {
						return event.filterCard({ name: card[2], nature: card[3] }, player, event);
					});
				return ui.create.dialog("累卵", [list, "vcard"]);
			},
			check(button) {
				if (get.event().getParent().type != "phase") {
					return 1;
				}
				return get.player().getUseValue({ name: button.link[2], nature: button.link[3] });
			},
			backup(links, player) {
				return {
					audio: "leiluan",
					filterCard: true,
					selectCard: () => get.event().olleiluan[1],
					check(card) {
						return 1 / (get.value(card) || 0.5);
					},
					viewAs: {
						name: links[0][2],
						nature: links[0][3],
					},
					position: "hes",
					popname: true,
				};
			},
			prompt(links) {
				return "将" + get.cnNumber(get.event().olleiluan[1]) + "张牌当作" + (get.translation(links[0][3]) || "") + "【" + get.translation(links[0][2]) + "】使用";
			},
		},
		hiddenCard(player, name) {
			if (player.getStat("skill").olleiluan) {
				return false;
			}
			let basic = lib.inpile.filter(i => get.type(i) == "basic");
			player.getRoundHistory("useCard", evt => {
				if (get.type(evt.card) == "basic") {
					basic.remove(evt.card.name);
				}
			});
			const num = lib.skill.olleiluan.getNum(player);
			return basic.includes(name) && player.countCards("he") >= num;
		},
		ai: {
			order(item, player) {
				if (player && get.event().type == "phase") {
					let list = get
						.inpileVCardList(info => {
							return get.info("olleiluan").hiddenCard(player, info[2]);
						})
						.map(card => {
							return { name: card[2], nature: card[3] };
						})
						.filter(card => player.getUseValue(card, true, true) > 0);
					if (!list.length) {
						return 0;
					}
					list.sort((a, b) => {
						return player.getUseValue(b, true, true) - player.getUseValue(a, true, true);
					});
					return get.order(list[0], player) * 1.01;
				}
				return 0.001;
			},
			respondSha: true,
			respondShan: true,
			skillTagFilter(player, tag, arg) {
				if (arg === "respond") {
					return false;
				}
				const name = tag == "respondSha" ? "sha" : "shan";
				return get.info("olleiluan").hiddenCard(player, name);
			},
			result: { player: 1 },
		},
		frequent: true,
		subfrequent: ["effect"],
		group: "olleiluan_effect",
		subSkill: {
			backup: {},
			effect: {
				audio: "olleiluan",
				trigger: { global: "roundEnd" },
				filter(event, player) {
					return player.getRoundHistory("useCard", evt => get.type(evt.card) == "basic").length >= lib.skill.olleiluan.getNum(player);
				},
				frequent: true,
				prompt2(event, player) {
					return "摸" + get.cnNumber(lib.skill.olleiluan.getNum(player)) + "张牌，然后视为使用一张本轮进入弃牌堆的普通锦囊牌";
				},
				async content(event, trigger, player) {
					await player.draw(lib.skill.olleiluan.getNum(player));
					let cards = [];
					const historys = _status.globalHistory;
					for (let i = historys.length - 1; i >= 0; i--) {
						const history = historys[i].everything;
						for (let j = history.length - 1; j >= 0; j--) {
							const evt = history[j];
							if (evt.name == "cardsDiscard" || (evt.name == "lose" && evt.position == ui.discardPile)) {
								cards.addArray(evt.cards.filterInD("d").reverse());
							}
						}
						if (historys[i].isRound) {
							break;
						}
					}
					cards.reverse();
					cards = cards.filter(card => get.type(card, false) == "trick" && player.hasUseTarget(card));
					if (cards.length) {
						const result = await player
							.chooseButton(["视为使用其中一张普通锦囊牌", cards], true)
							.set("ai", button => {
								const card = {
									name: get.name(button.link, false),
									nature: get.nature(button.link, false),
									suit: "none",
									number: null,
									isCard: true,
								};
								return get.player().getUseValue(card);
							})
							.forResult();
						if (result.bool) {
							const card = {
								name: get.name(result.links[0], false),
								nature: get.nature(result.links[0], false),
								suit: "none",
								number: null,
								isCard: true,
							};
							if (player.hasUseTarget(card)) {
								await player.chooseUseTarget(card, false, true);
							}
						}
					}
				},
			},
		},
	},
	olfuchao: {
		audio: "fuchao",
		trigger: { player: ["useCard", "respond"] },
		filter(event, player) {
			return Array.isArray(event.respondTo) && event.respondTo[0] != player;
		},
		forced: true,
		logTarget: event => event.respondTo[0],
		async content(event, trigger, player) {
			const evt = game.getGlobalHistory("useCard", evt => evt.card == trigger.respondTo[1])[0];
			let result;
			if (!player.countCards("he") && !evt.player.countCards("he")) {
				result = { index: 1 };
			} else {
				result = await player
					.chooseControl()
					.set("choiceList", ["弃置你与" + get.translation(evt.player) + "的各一张牌，然后其他角色不可响应此牌", "令" + get.translation(evt.card) + "对其他角色无效，然后" + get.translation(evt.card) + "对你额外结算一次"])
					.set("prompt", "覆巢：请选择一项")
					.set("ai", () => 0) //插眼，PZ157
					.forResult();
			}
			const targets = game.filterPlayer(i => i != player);
			if (result.index == 0) {
				await player.chooseToDiscard("he", true);
				await player.discardPlayerCard(evt.player, "he", true);
				if (targets.length) {
					evt.directHit.addArray(targets);
					game.log(targets, "不可响应", evt.card);
				}
			} else {
				evt.effectCount++;
				evt.excluded.addArray(targets);
				if (targets.length) {
					game.log(evt.card, "对", targets, "无效");
				}
			}
		},
	},
	//OL袁姬
	
	
	
	//OL轲比能
	
	//OL孙茹
	//持室神将
	
	
	//曹腾
	olyongzu: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return game.hasPlayer(t => t != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), lib.filter.notMe)
				.set("ai", target => {
					const player = get.event().player;
					if (get.attitude(player, target) <= 0) {
						return 0;
					}
					const list = get
						.info("olyongzu")
						.getList(player, target)
						.map(listx => listx[0][1])
						.filter(effect => !effect.filter || effect.filter(player));
					return Math.max(...list.map(effect => effect.ai(player))) + Math.max(...list.map(effect => effect.ai(target)));
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			let list = get.info("olyongzu").getList(player, target),
				choosed;
			for (const current of [player, target]) {
				const result = await current
					.chooseButton(["拥族：请选择一项执行", [list.filter(effect => choosed !== effect[0][0]), "textbutton"]], true)
					.set("filterButton", button => {
						const effect = button.link[1];
						return !effect.filter || effect.filter(get.player());
					})
					.set("target", target)
					.set("ai", button => {
						const { dialog, player, target } = get.event();
						const effect = button.link[1],
							buttons = dialog.buttons.slice(0).remove(button);
						if (target !== player) {
							const targetButton = buttons.maxBy(buttonx => buttonx.link[1].ai(target));
							if (targetButton) {
								return effect.ai(player) + targetButton.link[1].ai(target) * get.sgnAttitude(player, target);
							}
						}
						return effect.ai(player);
					})
					.forResult();
				if (result.bool) {
					if (!choosed) {
						choosed = result.links[0][0];
					}
					await result.links[0][1].content(current);
				}
			}
		},
		getList(player, target) {
			let list = [
				[
					"摸两张牌",
					{
						async content(player) {
							await player.draw(2);
						},
						ai(player) {
							return get.effect(player, { name: "draw" }, player, player);
						},
					},
				],
				[
					"回复1点体力",
					{
						async content(player) {
							await player.recover();
						},
						ai(player) {
							return get.recoverEffect(player, player, player);
						},
					},
				],
				[
					"复原武将牌",
					{
						async content(player) {
							if (player.isTurnedOver()) {
								await player.turnOver(false);
							}
							if (player.isLinked()) {
								await player.link(false);
							}
						},
						ai(player) {
							return (player.isTurnedOver() ? 3 : 0) + (player.isLinked() ? 2 : 0);
						},
					},
				],
			];
			if (get.mode() == "guozhan" ? target.isFriendOf(player) : target.group == player.group) {
				list.addArray([
					[
						"手牌上限+1",
						{
							async content(player) {
								player.addSkill("olyongzu_hand");
								player.addMark("olyongzu_hand", 1, false);
							},
							ai: () => 1,
						},
					],
					[
						"若为魏/群势力，则获得【奸雄】/【天命】直到你的下个回合开始",
						{
							async content(player) {
								player.addTempSkill("olyongzu_skill", { player: "phaseBegin" });
								const group = player[get.mode() == "guozhan" ? "identity" : "group"];
								const skill = group == "wei" ? "rejianxiong" : "tianming";
								await player.addAdditionalSkills("olyongzu_skill", skill, true);
							},
							filter: player => ["wei", "qun"].includes(player[get.mode() == "guozhan" ? "identity" : "group"]),
							ai(player) {
								return player[get.mode() == "guozhan" ? "identity" : "group"] == "wei" ? 2 : 3;
							},
						},
					],
				]);
			}
			return list.map(listx => [listx, listx[0]]);
		},
		derivation: ["rejianxiong", "tianming"],
		ai: { threaten: 3.5 },
		subSkill: {
			skill: {
				charlotte: true,
			},
			hand: {
				charlotte: true,
				markimage: "image/card/handcard.png",
				intro: { content: "手牌上限+#" },
				mod: {
					maxHandcard(player, num) {
						return num + player.countMark("olyongzu_hand");
					},
				},
			},
		},
	},
	olqingliu: {
		audio: 2,
		trigger: {
			global: "phaseBefore",
			player: ["enterGame", "dyingAfter"],
		},
		filter(event, player) {
			if (event.name == "dying") {
				const group = player.storage.olqingliu;
				if (!group || player.group == group) {
					return false;
				}
				return (
					game
						.getAllGlobalHistory("everything", evt => {
							return (
								evt.name == "dying" &&
								evt.player == player &&
								!game.getAllGlobalHistory("everything", evtx => {
									return evtx.name == "die" && evtx.player == player && evtx.getParent().name == "dying";
								}).length
							);
						})
						.indexOf(event) == 0
				);
			}
			return event.name != "phase" || game.phaseNumber == 0;
		},
		forced: true,
		async content(event, trigger, player) {
			if (trigger.name == "dying") {
				await player.changeGroup(player.storage.olqingliu);
			} else {
				const result = await player
					.chooseControl("wei", "qun")
					.set("ai", () => {
						return get.rand(0, 1);
					})
					.set("prompt", "清流：请选择你的势力")
					.forResult();
				if (result.control) {
					const group = result.control;
					player.popup(group + "2");
					game.log(player, "选择了", "#y" + get.translation(group + "2"));
					player.storage.olqingliu = group == "wei" ? "qun" : "wei";
					if (player.group != group) {
						await player.changeGroup(group);
					}
				}
			}
		},
	},
	rejianxiong_caoteng: { audio: true },
	tianming_caoteng: { audio: true },
	//步度根
	//古希腊掌管扣工资的神（bushi
	olkouchao: {
		audio: 2,
		init(player, skill) {
			if (!player.storage[skill]) {
				player.storage[skill] = ["sha", "huogong", "guohe"];
			}
		},
		hiddenCard(player, name) {
			const storage = player.getStorage("olkouchao");
			for (let i = 0; i < storage.length; i++) {
				if (!player.getStorage("olkouchao_used").includes(i) && name == storage[i]) {
					return true;
				}
			}
			return false;
		},
		enable: "chooseToUse",
		filter(event, player) {
			if (!player.countCards("hes")) {
				return false;
			}
			const storage = player.getStorage("olkouchao");
			for (let i = 0; i < storage.length; i++) {
				if (player.getStorage("olkouchao_used").includes(i)) {
					continue;
				}
				if (event.filterCard(get.autoViewAs({ name: storage[i] }, "unsure"), player, event)) {
					return true;
				}
			}
			return false;
		},
		chooseButton: {
			dialog(event, player) {
				const storage = player.getStorage("olkouchao");
				let list = [];
				for (let i = 0; i < storage.length; i++) {
					const name = storage[i];
					list.push([get.translation(get.type(name)), "", name, undefined, i]);
				}
				return ui.create.dialog("寇钞", [list, "vcard"]);
			},
			filter(button, player) {
				const evt = get.event().getParent();
				return evt.filterCard(get.autoViewAs({ name: button.link[2] }, "unsure"), player, evt) && !player.getStorage("olkouchao_used").includes(button.link[4]);
			},
			check(button) {
				const evt = get.event().getParent();
				const player = get.event().player;
				if (evt.type != "phase") {
					return 1;
				}
				if (button.link[2] == "jiu") {
					if (player.getUseValue({ name: "jiu" }) <= 0) {
						return 0;
					}
					if (player.countCards("h", "sha")) {
						return player.getUseValue({ name: "jiu" });
					}
					return 0;
				}
				return player.getUseValue({ name: button.link[2] }) / 4;
			},
			backup(links, player) {
				return {
					filterCard: true,
					position: "hes",
					viewAs: {
						name: links[0][2],
						storage: { olkouchao: links[0][4] + 1 },
					},
					async precontent(event, trigger, player) {
						if (!player.storage.olkouchao_used) {
							player.when({ global: "roundStart" }).step(async () => delete player.storage.olkouchao_used);
						}
						player.markAuto("olkouchao_used", [lib.skill.olkouchao_backup.viewAs.storage.olkouchao - 1]);
						player.addTempSkill("olkouchao_effect");
					},
				};
			},
			prompt(links, player) {
				const name = links[0][2],
					index = links[0][4] + 1;
				return '###寇钞###<div class="text center">将一张牌当作【' + get.translation(name) + "】使用，然后修改【寇钞】的第" + get.cnNumber(index, true) + "项</div>";
			},
		},
		ai: {
			order(_, player) {
				if (!player || get.event().type != "phase") {
					return 1;
				}
				let names = player.getStorage("olkouchao").slice();
				for (let i = 0; i < names.length; i++) {
					if (player.getStorage("olkouchao_used").includes(i)) {
						names.splice(i--, 1);
					}
				}
				names = names.map(name => {
					return { name: name };
				});
				names.sort((a, b) => {
					return player.getUseValue(b, true, true) - player.getUseValue(a, true, true);
				});
				let max = get.order(names[0], player);
				if (max > 0) {
					max += 0.3;
				}
				return max;
			},
			respondShan: true,
			respondSha: true,
			skillTagFilter(player, tag, arg) {
				if (arg == "respond") {
					return false;
				}
				if (!player.countCards("hes")) {
					return false;
				}
				return player.getStorage("olkouchao").includes(tag == "respondSha" ? "sha" : "shan");
			},
			result: {
				player(player) {
					const dying = get.event().dying;
					return dying ? get.attitude(player, dying) : 1;
				},
			},
		},
		subSkill: {
			backup: {},
			effect: {
				charlotte: true,
				trigger: { player: "useCardAfter" },
				filter(event, player) {
					return (event.card.storage || {}).olkouchao;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const cards = game
						.getAllGlobalHistory("everything", evt => {
							if (!evt.cards || !evt.cards.someInD("d")) {
								return false;
							}
							if (evt.name == "lose") {
								return evt.position == ui.discardPile;
							}
							if (evt.name != "cardsDiscard") {
								return false;
							}
							const evtx = evt.getParent();
							if (evtx.name != "orderingDiscard") {
								return false;
							}
							const evt2 = evtx.relatedEvent || evtx.getParent();
							return evt2 && evt2.name != "useCard";
						})
						.map(evt => evt.cards.filterInD("d"))
						.flat()
						.reverse();
					const card = cards.find(card => ["basic", "trick"].includes(get.type(card)));
					if (card) {
						const index = (trigger.card.storage || {}).olkouchao;
						player.storage.olkouchao[index - 1] = card.name;
						game.log(player, "修改", "#g【寇钞】", "的", "#y第" + get.cnNumber(index, true) + "项", "为", "#g【" + get.translation(card.name) + "】");
						if (player.storage.olkouchao.every(name => get.type(name) == "basic")) {
							player.storage.olkouchao = ["shunshou", "shunshou", "shunshou"];
							game.log(player, "修改", "#g【寇钞】", "的", "#y所有项", "为", "#g【顺手牵羊】");
						}
					}
				},
			},
		},
	},
	//马玩
	olhunjiang: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(target => lib.skill.olhunjiang.filterTarget(null, player, target));
		},
		filterTarget(card, player, target) {
			return target != player && player.inRange(target);
		},
		usable: 1,
		selectTarget: [1, Infinity],
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const targets = event.targets.sortBySeat();
			let answer_result = [[], []];
			const map = await game.chooseAnyOL(targets, get.info(event.name).chooseControl, [player]).forResult();
			for (const i of targets) {
				i.addExpose(0.05);
				const result = map.get(i).control;
				if (result == "成为目标") {
					answer_result[0].push(i);
				} else {
					answer_result[1].push(i);
				}
				i.popup(result);
				game.log(i, "选择了", "#y" + result);
			}
			await game.delay();
			if (answer_result[0].length) {
				answer_result[0].sortBySeat();
				player.addTempSkill("olhunjiang_addTarget");
				player.markAuto("olhunjiang_addTarget", answer_result[0]);
				if (!answer_result[1].length) {
					await player.draw(answer_result[0].length);
				}
			}
			if (answer_result[1].length) {
				answer_result[1].sortBySeat();
				await player.draw(answer_result[1].length);
				if (!answer_result[0].length) {
					player.addTempSkill("olhunjiang_addTarget");
					player.markAuto("olhunjiang_addTarget", answer_result[1]);
				}
			}
		},
		ai: {
			order(_, player) {
				return get.order({ name: "sha" }, player) + 1;
			},
			result: {
				target(player, target) {
					return get.sgn(get.sgn(get.attitude(player, target)) + 0.5);
				},
			},
		},
		chooseControl(player, source, eventId) {
			const str = get.translation(source);
			return player
				.chooseControl("成为目标", "令其摸牌")
				.set("prompt", "###" + str + "对你发动了【浑疆】，请选择一项" + '###<div class="text center">若所有角色选择了同一项，则所有角色也执行另一项</div>')
				.set("choiceList", ["令" + str + "本阶段使用【杀】可以额外指定你为目标", "令" + str + "摸一张牌"])
				.set("source", source)
				.set("id", eventId)
				.set("_global_waiting", true)
				.set("ai", () => get.event().idx)
				.set(
					"idx",
					(function () {
						let cha = get.effect(player, { name: "sha" }, source, player) * source.mayHaveSha(player, "use", null, "odds") - get.effect(player, { name: "draw" }, source, player);
						if (Math.abs(cha) < player.hp * player.hp) {
							return [0, 1].randomGet();
						}
						if (cha > 0) {
							return 0;
						}
						return 1;
					})()
				);
		},
		subSkill: {
			addTarget: {
				audio: "olhunjiang",
				charlotte: true,
				onremove: true,
				intro: { content: "本阶段使用【杀】可以额外指定$为目标" },
				trigger: { player: "useCard2" },
				filter(event, player) {
					if (event.card.name != "sha") {
						return false;
					}
					return game.hasPlayer(target => {
						if (!player.getStorage("olhunjiang_addTarget").includes(target)) {
							return false;
						}
						return !event.targets.includes(target) && lib.filter.targetEnabled2(event.card, player, target) && lib.filter.targetInRange(event.card, player, target);
					});
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget(
							get.prompt(event.skill),
							"令任意名【浑疆】选择成为额外目标的角色成为" + get.translation(trigger.card) + "的目标",
							(card, player, target) => {
								if (!player.getStorage("olhunjiang_addTarget").includes(target)) {
									return false;
								}
								const event = get.event().getTrigger();
								return !event.targets.includes(target) && lib.filter.targetEnabled2(event.card, player, target) && lib.filter.targetInRange(event.card, player, target);
							},
							[1, Infinity]
						)
						.set("ai", target => {
							const player = get.event().player,
								event = get.event().getTrigger();
							return get.effect(target, event.card, player);
						})
						.forResult();
				},
				async content(event, trigger, player) {
					trigger.targets.addArray(event.targets);
					game.log(event.targets, "成为了", trigger.card, "的额外目标");
				},
			},
		},
	},
	//蒋琬
	
	
	//蔡瑁
	olzuolian: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return player.getHp() > 0 && game.hasPlayer(target => target.countCards("h"));
		},
		filterTarget(card, player, target) {
			return target.countCards("h");
		},
		selectTarget() {
			return [1, get.event().player.getHp()];
		},
		usable: 1,
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const targets = event.targets.sortBySeat();
			const cards = targets.slice().map(i => i.getCards("h").randomGet());
			const next = player
				.showCards(cards, get.translation(player) + "发动了【佐练】")
				.set("customButton", button => {
					const target = get.owner(button.link);
					button.querySelector(".info").innerHTML = target.getName();
				})
				.set("log", (cards, player) => [player, "展示了", cards.map(card => get.owner(card)), "的", cards])
				.set("delay_time", Math.min(targets.length * 2.5, 7.5))
				.set("closeDialog", false);
			await next;
			//videoId只有执行了事件才会有！
			const id = next.videoId;
			const update = id => {
				const dialog = get.idDialog(id);
				if (dialog) {
					const div = dialog.querySelector(".caption");
					div.innerHTML = "是否将这些牌与牌堆或弃牌堆中的属性杀交换？";
					ui.update();
				}
			};
			if (player.isOnline2()) {
				player.send(update, id);
			} else {
				update(id);
			}
			const result = await player.chooseBool().set("dialog", get.idDialog(id)).forResult();
			game.broadcastAll("closeDialog", id);
			if (!result?.bool) {
				return;
			}
			const cards_cardPile = Array.from(ui.cardPile.childNodes).filter(i => i.name == "sha" && get.nature(i, false));
			const cards_discardPile = Array.from(ui.discardPile.childNodes).filter(i => i.name == "sha" && get.nature(i, false));
			let hasFire = true;
			for (let i = 0; i < targets.length; i++) {
				let target = targets[i];
				let card = cards[i];
				let cardx;
				if (hasFire) {
					let cardxs = get.cardPile(card => {
						return card.name == "sha" && game.hasNature(card, "fire");
					});
					if (cardxs) {
						cardx = cardxs;
					} else {
						hasFire = false;
					}
				}
				if (!hasFire) {
					let cardxs = get.cardPile(card => {
						return card.name == "sha" && get.nature(card, false);
					});
					if (cardxs) {
						cardx = cardxs;
					} else {
						player.popup("杯具");
						player.chat("我属性【杀】呢？！");
						game.log("但牌堆和弃牌堆都没有属性【杀】！");
						return;
					}
				}
				if (!cardx) {
					return;
				}
				let position;
				if (cards_cardPile.includes(cardx)) {
					position = "牌堆";
					target.$throw([card], 1000);
					await target
						.lose([card], ui.cardPile)
						.set("insert_index", () => {
							return ui.cardPile.childNodes[get.event().num];
						})
						.set("num", cards_cardPile.indexOf(cardx));
				} else if (cards_discardPile.includes(cardx)) {
					position = "弃牌堆";
					await target.loseToDiscardpile(card);
				}
				game.log(target, "将", cards[i], `与${position}的`, cardx, "交换");
				await target.gain(cardx, "gain2").set("log", false);
			}
		},
		ai: {
			order: 10,
			result: {
				target(player, target) {
					//插个眼，等PZ157拯救此AI
					return 0.5 - Math.random();
				},
			},
		},
	},
	oljingzhou: {
		audio: 2,
		trigger: { player: "damageBegin3" },
		filter(event, player) {
			return player.getHp() > 0;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), [1, player.getHp()])
				.set("ai", target => {
					const player = get.event().player,
						trigger = get.event().getTrigger();
					if (trigger.hasNature() && target == player) {
						return -get.effect(target, { name: "tiesuo" }, player, player);
					}
					return get.effect(target, { name: "tiesuo" }, player, player);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			for (const i of event.targets) {
				await i.link(!i.isLinked());
			}
		},
	},
	//裴秀
	//我们三国杀也有属于自己的爽文.jpg
	olmaozhu: {
		audio: 2,
		trigger: { source: "damageBegin1" },
		filter(event, player) {
			const count = lib.skill.olmaozhu.countSkill;
			if (!player.isPhaseUsing() || count(player) <= count(event.player)) {
				return false;
			}
			const evtx = event.getParent("phaseUse");
			return !player.getHistory("sourceDamage", evt => {
				return evt.getParent("phaseUse") == evtx && count(player) > count(evt.player);
			}).length;
		},
		forced: true,
		logTarget: "player",
		async content(event, trigger, player) {
			trigger.num++;
		},
		countSkill(player) {
			return player.getSkills(null, false, false).filter(i => {
				const info = get.info(i);
				if (info) {
					if (info.charlotte) {
						return get.plainText(get.translation(`${i}_info`)).length > 0;
					}
					return true;
				}
				return false;
			}).length;
		},
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + lib.skill.olmaozhu.countSkill(player);
				}
			},
			maxHandcard(player, num) {
				return num + lib.skill.olmaozhu.countSkill(player);
			},
		},
	},
	oljinlan: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			const count = lib.skill.olmaozhu.countSkill;
			return player.countCards("h") < Math.max(...game.filterPlayer().map(i => count(i)));
		},
		manualConfirm: true,
		prompt() {
			const count = lib.skill.olmaozhu.countSkill;
			return "将手牌数摸至" + get.cnNumber(Math.max(...game.filterPlayer().map(i => count(i)))) + "张";
		},
		usable: 1,
		async content(event, trigger, player) {
			const count = lib.skill.olmaozhu.countSkill;
			await player.drawTo(Math.max(...game.filterPlayer().map(i => count(i))));
		},
		ai: {
			order: 0.000000114514191981,
			result: { player: 1 },
		},
	},
	//鸭蛋
	olqingya: {
		audio: 2,
		trigger: { player: "useCardToPlayered" },
		filter(event, player) {
			const { target } = event;
			if (event.targets.length != 1 || target == player || [player, target].some(i => i.hasSkill("undist")) || !target.isIn()) {
				return false;
			}
			if (event.card.name != "sha") {
				return false;
			}
			const [left, right, left2, right2] = get.info("saodi").getTargets(player, target);
			return (target == left2 && left.some(i => i.countDiscardableCards(player, "h"))) || (target == right2 && right.some(i => i.countDiscardableCards(player, "h")));
		},
		aiJudge(player, target, bool) {
			let left3 = false,
				right3 = false;
			let eff_left = 0,
				eff_right = 0;
			const [left, right, left2, right2] = get.info("saodi").getTargets(player, target);
			const card = { name: "guohe_copy", position: "h" };
			if (target == left2) {
				for (const i of left) {
					if (i.countDiscardableCards(player, "h")) {
						left3 = true;
						eff_left += get.effect(i, card, player, player);
					}
				}
			}
			if (target == right2) {
				for (const i of right) {
					if (i.countDiscardableCards(player, "h")) {
						right3 = true;
						eff_right += get.effect(i, card, player, player);
					}
				}
			}
			if (left3 && right3) {
				if (!bool) {
					return Math.max(eff_left, eff_right);
				}
				if (eff_left > Math.max(0, eff_right)) {
					return "↖顺时针";
				}
				if (eff_right > Math.max(0, eff_left)) {
					return "逆时针↗";
				}
				return "cancel2";
			} else if (left3) {
				if (bool) {
					return eff_left > 0 ? "↖顺时针" : "cancel2";
				}
				return eff_left;
			} else if (right3) {
				if (bool) {
					return eff_right > 0 ? "逆时针↗" : "cancel2";
				}
				return eff_right;
			} else {
				return bool ? "cancel2" : 0;
			}
		},
		async cost(event, trigger, player) {
			const choices = [];
			const { skill } = event,
				{ target } = trigger;
			const [left, right, left2, right2] = get.info("saodi").getTargets(player, target);
			if (target == left2 && left.some(i => i.countDiscardableCards(player, "h"))) {
				choices.push("↖顺时针");
			}
			if (target == right2 && right.some(i => i.countDiscardableCards(player, "h"))) {
				choices.push("逆时针↗");
			}
			choices.push("cancel2");
			const { control } = await player
				.chooseControl(choices)
				.set("prompt", get.prompt(skill))
				.set("prompt2", `弃置自己和${get.translation(target)}某个方向之间的所有角色（不包括你与其）各一张手牌`)
				.set("choices", choices)
				.set("ai", () => {
					const evt = get.event().getTrigger();
					return lib.skill.olqingya.aiJudge(evt.player, evt.target, true);
				})
				.forResult();
			if (control === "cancel2") {
				return;
			}
			const targets = [];
			game.log(player, "选择了", "#g" + control);
			if (control == "↖顺时针") {
				let current = player.getPrevious();
				while (current != target) {
					if (current.countDiscardableCards(player, "h")) {
						targets.push(current);
					}
					current = current.getPrevious();
				}
			} else {
				let current = player.getNext();
				while (current != target) {
					if (current.countDiscardableCards(player, "h")) {
						targets.push(current);
					}
					current = current.getNext();
				}
			}
			event.result = {
				bool: true,
				targets: targets,
			};
		},
		async content(event, trigger, player) {
			for (const current of event.targets.sortBySeat()) {
				if (!current.countDiscardableCards(player, "h")) {
					continue;
				}
				player.line(current);
				await player.discardPlayerCard(current, true, "h");
			}
			await game.delayx();
			let evt = trigger;
			while (true) {
				if (!evt.name || lib.phaseName.includes(evt.name)) {
					break;
				}
				evt = evt.getParent();
			}
			if (player.getHistory("custom", evtx => evtx.olqingya === evt.name).length) {
				return;
			}
			player.getHistory("custom").push({ olqingya: evt.name });
			const curPhaseName = evt.name;
			player
				.when({
					global: ["phaseAnyEnd", "phaseAfter"],
				})
				.filter(evt => {
					if (evt.name === "phase") {
						return true;
					}
					let evt2 = trigger;
					while (true) {
						if (!evt2.name || lib.phaseName.includes(evt2.name)) {
							break;
						}
						evt2 = evt2.getParent();
					}
					return evt2.name !== evt.name;
				})
				.step(async (event, trigger, player) => {
					if (trigger.name === "phase") {
						return;
					}
					const history = player.getHistory("useSkill", evt => {
							if (evt.skill !== "olqingya") {
								return false;
							}
							const evtx = evt.event.getParent(curPhaseName);
							if (!evtx || evtx.name !== curPhaseName) {
								return false;
							}
							return true;
						}),
						cards = [];
					history.forEach(evt => {
						game.countPlayer2(current => {
							current.checkHistory("lose", evtx => {
								if (evtx.getParent(4) !== evt.event) {
									return;
								}
								cards.addArray(evtx.cards.filterInD("d"));
							});
						}, true);
					});
					if (!cards.length) {
						return;
					}
					event.cards = cards;
					const result = await player
						.chooseButton(["倾轧：是否使用其中的一张牌？", event.cards])
						.set("filterButton", button => {
							return get.player().hasUseTarget(button.link);
						})
						.set("ai", button => {
							return get.player().getUseValue(button.link);
						})
						.forResult();
					if (result.bool) {
						const card = result.links[0];
						player.$gain2(card, false);
						await game.delayx();
						await player.chooseUseTarget(card, true);
					}
				});
		},
		ai: {
			effect: {
				player_use(card, player, target) {
					if (!target || player._olqingya_judging || ui.selected.targets.length || player == target || target.hasSkill("undist")) {
						return;
					}
					if (typeof card != "object" || card.name != "sha") {
						return false;
					}
					player._olqingya_judging = true;
					var effect = lib.skill.olqingya.aiJudge(player, target);
					delete player._olqingya_judging;
					if (effect > 0) {
						return [1, effect / Math.max(0.01, get.attitude(player, player))];
					}
				},
			},
		},
	},
	oltielun: {
		init(player, skill) {
			player.addSkill(skill + "_mark");
		},
		mod: {
			globalFrom(from, to, distance) {
				return distance - from.countMark("oltielun_mark");
			},
		},
		subSkill: {
			mark: {
				trigger: {
					player: "useCard1",
					global: "roundStart",
				},
				filter(event, player) {
					return event.name == "useCard" || player.hasMark("oltielun_mark");
				},
				charlotte: true,
				firstDo: true,
				silent: true,
				async content(event, trigger, player) {
					if (trigger.name == "useCard") {
						player.addMark(event.name, 1, false);
					} else {
						player.clearMark(event.name, false);
					}
				},
				intro: { content: "本轮已使用#张牌" },
			},
		},
	},
	//SP孙策
	olliantao: {
		audio: 2,
		trigger: { player: "phaseUseBegin" },
		filter(event, player) {
			return game.hasPlayer(target => target != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), lib.filter.notMe)
				.set("ai", target => {
					const player = get.event().player,
						att = get.attitude(player, target);
					const colors = Object.keys(lib.color).filter(i => i != "none");
					if (
						!colors.some(color =>
							player.hasCard(card => {
								const juedou = get.autoViewAs({ name: "juedou" }, [card]);
								return player.canUse(juedou, target, false);
							}, "h")
						)
					) {
						return 20 + (3 - get.sgn(att)) + Math.random();
					}
					const effs = colors.reduce((list, color) => {
						const cards = player.getCards("h", card => {
							const juedou = get.autoViewAs({ name: "juedou" }, [card]);
							return player.canUse(juedou, target, false);
						});
						if (cards.length) {
							list.push(
								cards.reduce((sum, card) => {
									const juedou = get.autoViewAs({ name: "juedou" }, [card]);
									return sum + get.effect(target, juedou, player, player);
								}, 0)
							);
						}
						return list;
					}, []);
					return Math[att > 0 ? "max" : "min"].apply(Math, effs);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			const colors = Object.keys(lib.color).filter(i => i != "none");
			if (colors.length && player.countCards("h")) {
				const result = await target
					.chooseControl(colors)
					.set("prompt", "连讨：请选择一个颜色")
					.set("ai", () => {
						const player = get.event().player,
							source = get.event().getParent().player;
						let controls = get.event().controls.slice();
						if (controls.length == 1) {
							return controls[0];
						}
						const getSum = function (color, player, source) {
							return source
								.getCards("h", card => {
									if (get.color(card) != color) {
										return false;
									}
									const juedou = get.autoViewAs({ name: "juedou" }, [card]);
									return source.canUse(juedou, player, false);
								})
								.reduce((num, card) => {
									const juedou = get.autoViewAs({ name: "juedou" }, [card]);
									return num + get.effect(player, juedou, source, player);
								}, 0);
						};
						return controls.sort((a, b) => getSum(b, player, source) - getSum(a, player, source))[0];
					})
					.set("prompt2", get.translation(player) + "将对你依次使用由其手牌中所有此颜色的牌转化的【决斗】")
					.forResult();
				const color = result.control;
				game.broadcastAll(
					(color, target) => {
						lib.skill.olliantao_backup.filterCardx = [color, target];
						lib.skill.olliantao_backup.filterCard = function (card, player) {
							const list = lib.skill.olliantao_backup.filterCardx;
							if (get.color(card) != list[0]) {
								return false;
							}
							const juedou = get.autoViewAs({ name: "juedou" }, [card]);
							return player.canUse(juedou, list[1], false);
						};
					},
					color,
					target
				);
				await player.showHandcards();
				while (
					target.isIn() &&
					player.hasCard(card => lib.skill.olliantao_backup.filterCard(card, player)) &&
					!game.getGlobalHistory("everything", evt => {
						return evt.name == "dying" && [player, target].includes(evt.player) && evt.getParent(event.name) == event;
					}).length
				) {
					await player
						.chooseToUse()
						.set("forced", true)
						.set("openskilldialog", "连讨：将一张" + get.translation(color) + "手牌当作【决斗】对" + get.translation(target) + "使用")
						.set("norestore", true)
						.set("_backupevent", "olliantao_backup")
						.set("custom", {
							add: {},
							replace: { window() {} },
						})
						.backup("olliantao_backup")
						.set("targetRequired", true)
						.set("complexTarget", true)
						.set("complexSelect", true)
						.set("filterTarget", function (card, player, target) {
							if (target != _status.event.sourcex && !ui.selected.targets.includes(_status.event.sourcex)) {
								return false;
							}
							return lib.filter.targetEnabled.apply(this, arguments);
						})
						.set("sourcex", target)
						.set("addCount", false);
				}
			}
			const num = player
				.getHistory("sourceDamage", evt => {
					return evt.getParent(4) == event;
				})
				.reduce((sum, evt) => sum + evt.num, 0);
			if (num) {
				await player.draw(num);
			}
			if (
				event.name == "olliantao" &&
				!game.hasPlayer2(current => {
					return current.getHistory("damage", evt => {
						return evt.getParent(4) == event;
					}).length;
				})
			) {
				await player.draw(3);
				player.addTempSkill("olliantao_buff");
				player.addMark("olliantao_buff", 3, false);
			}
			if (
				event.name == "junkliantao" &&
				!target.getHistory("damage", evt => {
					return evt.getParent(4) == event;
				}).length
			) {
				await player.draw();
				player.addTempSkill("olliantao_buff");
				player.addMark("olliantao_buff", 1, false);
			}
		},
		subSkill: {
			backup: {
				viewAs: { name: "juedou" },
				position: "h",
				check: () => 1 + Math.random(),
				log: false,
			},
			buff: {
				charlotte: true,
				onremove: true,
				mod: {
					maxHandcard(player, num) {
						return num + player.countMark("olliantao_buff");
					},
					cardEnabled(card) {
						if (card.name == "sha") {
							return false;
						}
					},
				},
				intro: { content: "手牌上限+#，不能使用【杀】" },
			},
		},
	},
	//王战孙策，但是通渠
	junkliantao: {
		audio: "olliantao",
		inherit: "olliantao",
	},
	//刘辟
	olyicheng: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		async content(event, trigger, player) {
			let num = player.maxHp,
				cards = get.cards(num, true);
			await player.showCards(cards, get.translation(player) + "发动了【易城】");
			if (player.countCards("h")) {
				const sum = cards.reduce((num, card) => num + get.number(card), 0);
				const { bool, moved } = await player
					.chooseToMove("易城：请选择你要交换的牌")
					.set("filterMove", (from, to) => {
						return typeof to !== "number";
					})
					.set("list", [
						[
							"牌堆顶",
							cards,
							list => {
								const { sum } = get.event();
								const sum2 = list.reduce((num, card) => num + get.number(card, false), 0);
								return "牌堆顶（现" + sum2 + { 0: "=", "-1": "<", 1: ">" }[get.sgn(sum2 - sum).toString()] + "原" + sum + "）";
							},
						],
						["手牌", player.getCards("h")],
					])
					.set("filterOk", moved => moved[1].some(i => !get.owner(i)))
					.set("processAI", list => {
						const player = get.event().player,
							limit = Math.min(get.event().num, player.countCards("h"));
						let cards = list[0][1].slice(),
							hs = player.getCards("h");
						if (cards.reduce((num, card) => num + get.value(card), 0) > player.getCards("h").reduce((num, card) => num + get.value(card), 0)) {
							cards.sort((a, b) => get.number(a) - get.number(b));
							hs.sort((a, b) => get.number(b) - get.number(a));
							let cards2 = cards.slice(0, limit),
								hs2 = hs.slice(0, limit);
							if (hs2.reduce((num, card) => num + get.number(card), 0) > cards2.reduce((num, card) => num + get.number(card), 0)) {
								cards.removeArray(cards2);
								hs.removeArray(hs2);
								return [cards.concat(hs2), hs.concat(cards2)];
							}
							return [cards, hs];
						} else {
							cards.sort((a, b) => get.value(b) - get.value(a));
							hs.sort((a, b) => get.value(a) - get.value(b));
							let cards2 = cards.slice(0, limit),
								hs2 = hs.slice(0, limit),
								list = [cards, hs];
							for (let i = 0; i < limit; i++) {
								if (get.value(cards2[i]) > get.value(hs2[i])) {
									const change = [cards2[i], hs2[i]];
									cards[i] = change[1];
									hs[i] = change[0];
								} else {
									break;
								}
							}
							return list;
						}
					})
					.set("sum", sum)
					.set("num", num)
					.forResult();
				if (bool) {
					const puts = player.getCards("h", i => moved[0].includes(i));
					const gains = cards.filter(i => moved[1].includes(i));
					if (puts.length && gains.length) {
						player.$throw(puts, 1000);
						await player.lose(puts, ui.special);
						await player.gain(gains, "gain2");
						//调整手牌顺序
						player.getCards("h").forEach(i => i.goto(ui.special));
						player.directgain(moved[1].reverse(), false);

						cards = moved[0].slice();
						if (cards.length) {
							await game.cardsGotoOrdering(cards);
							await game.cardsGotoPile(cards.slice().reverse(), "insert");
							game.log(cards, "被放回了牌堆顶");
							game.updateRoundNumber();
						}
						await player.showCards(cards, get.translation(player) + "【易城】第一次交换后");
						if (cards.reduce((num, card) => num + get.number(card), 0) > sum && player.countCards("h")) {
							const { bool } = await player
								.chooseBool("易城：是否使用全部手牌交换" + get.translation(cards) + "？")
								.set(
									"choice",
									(() => {
										return cards.reduce((num, card) => num + get.value(card), 0) > player.getCards("h").reduce((num, card) => num + get.value(card), 0);
									})()
								)
								.forResult();
							if (bool) {
								const hs = player.getCards("h");
								player.$throw(hs, 1000);
								await player.lose(hs, ui.special);
								await player.gain(cards, "gain2");
								cards = hs.slice();
								if (cards.length) {
									await game.cardsGotoOrdering(cards);
									await game.cardsGotoPile(cards.slice().reverse(), "insert");
									game.log(cards, "被放回了牌堆顶");
									game.updateRoundNumber();
								}
								await player.showCards(cards, get.translation(player) + "【易城】第二次交换后");
							}
						}
					}
				}
			}
		},
		ai: {
			order: 9,
			result: { player: 1 },
		},
	},
	//陆凯
	
	
	//刘磐
	olpijing: {
		audio: 2,
		trigger: { player: "useCardToPlayered" },
		filter(event, player) {
			return (event.card.name == "sha" || get.type(event.card) == "trick") && event.targets.length == 1;
		},
		usable: 1,
		locked: false,
		async cost(event, trigger, player) {
			const num = Math.max(1, player.getDamagedHp());
			event.result = await player
				.chooseTarget(get.prompt(event.skill), [1, num], (card, player, target) => {
					const trigger = get.event().getTrigger();
					if (target == player) {
						return false;
					}
					if (trigger.targets.includes(target)) {
						return true;
					}
					return lib.filter.targetEnabled2(trigger.card, player, target) && lib.filter.targetInRange(trigger.card, player, target);
				})
				.set("ai", target => {
					const player = get.event().player,
						trigger = get.event().getTrigger();
					return (trigger.targets.includes(target) ? -1 : 1) * get.effect(target, trigger.card, player, player) * (target.getStorage("olpijing_effect").includes(player) ? 2 : 1) + get.effect(target, { name: "shunshou_copy2" }, player, player);
				})
				.set("prompt2", "令至多" + get.cnNumber(num) + "名角色成为或取消成为" + get.translation(trigger.card) + "的目标并随机交给你一张牌")
				.forResult();
		},
		async content(event, trigger, player) {
			const targets = event.targets;
			for (const i of targets) {
				trigger.targets[!trigger.targets.includes(i) ? "add" : "remove"](i);
			}
			for (const target of targets) {
				target.addSkill("olpijing_effect");
				target.markAuto("olpijing_effect", [player]);
				const cards = target.getGainableCards(player, "he");
				if (cards.length) {
					await target.give(cards.randomGets(1), player);
				}
			}
		},
		mod: {
			aiOrder(player, card, num) {
				if (!(card.name == "sha" || get.type(card) == "trick")) {
					return;
				}
				const info = get.info(card);
				if (
					info &&
					!info.notarget &&
					(info.toself || info.singleCard || !info.selectTarget || info.selectTarget == 1) &&
					game.countPlayer(target => {
						if (get.effect(target, card, player, player) <= 0) {
							return false;
						}
						return lib.filter.targetEnabled2(card, player, target) && lib.filter.targetInRange(card, player, target);
					}) > 1
				) {
					return num + 0.01;
				}
			},
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove: true,
				intro: {
					content: "使用的下一张基本牌或普通锦囊牌指定唯一目标时，可指定$为额外目标或摸一张牌",
				},
				trigger: { player: "useCardToPlayer" },
				filter(event, player) {
					return (get.type(event.card) == "basic" || get.type(event.card) == "trick") && event.targets.length == 1;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const storage = player.getStorage("olpijing_effect");
					player.removeSkill("olpijing_effect");
					const { bool, targets } = await player
						.chooseTarget("披荆：请选择此牌的额外目标", [1, storage.length], (card, player, target) => {
							const trigger = get.event().getTrigger();
							return !trigger.targets.includes(target) && get.event().storage.includes(target) && lib.filter.targetEnabled2(trigger.card, player, target) && lib.filter.targetInRange(trigger.card, player, target);
						})
						.set("prompt2", "不选择的角色视为你选择摸牌项")
						.set("ai", target => {
							const player = get.event().player,
								trigger = get.event().getTrigger();
							return get.effect(target, trigger.card, player, player) - get.effect(player, { name: "draw" }, player, player);
						})
						.set("storage", storage)
						.forResult();
					if (bool) {
						player.line(targets);
						trigger.targets.addArray(targets);
						if (storage.length - targets.length > 0) {
							player.draw(storage.length - targets.length);
						}
					} else {
						player.draw(storage.length);
					}
				},
			},
		},
	},
	//郭图
	olqushi: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		delay: false,
		async content(event, trigger, player) {
			await player.draw();
			if (player.countCards("h") && game.hasPlayer(target => target != player)) {
				const { bool, targets, cards } = await player
					.chooseCardTarget({
						forced: true,
						prompt: "将一张手牌作为“趋”扣置于其他角色的武将牌上",
						filterTarget: lib.filter.notMe,
						filterCard: true,
						position: "h",
						ai1(card) {
							if (get.type2(card, false) == "equip") {
								return 1 - get.value(card);
							}
							return 7 - get.value(card);
						},
						ai2(target) {
							const att = get.sgn(get.sgn(get.attitude(get.event().player, target)) + 0.5);
							return (target.countCards("h") + 1) * att;
						},
					})
					.forResult();
				if (bool) {
					const target = targets[0];
					target.addSkill("olqushi_effect");
					target.markAuto("olqushi_effect", [player]);
					game.log(player, "将一张牌扣置于", target, "的武将牌上");
					target.addToExpansion(cards, player, "giveAuto").gaintag.add("olqushi_effect");
				}
			}
		},
		ai: {
			order: 1,
			result: { player: 1 },
		},
		subSkill: {
			effect: {
				charlotte: true,
				onremove(player, skill) {
					delete player.storage[skill];
					const cards = player.getExpansions(skill);
					if (cards.length) {
						player.loseToDiscardpile(cards);
					}
				},
				marktext: "趋",
				intro: {
					content: "expansion",
					markcount: "expansion",
					mark(dialog, storage, player) {
						if (storage.some(source => source.isUnderControl(true))) {
							dialog.add(player.getExpansions("olqushi_effect"));
						} else {
							return "共扣置" + get.cnNumber(player.getExpansions("olqushi_effect").length) + "张“趋”";
						}
					},
				},
				trigger: { player: "phaseJieshuBegin" },
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const cards = player.getExpansions("olqushi_effect");
					if (cards.length) {
						await player.loseToDiscardpile(cards);
						const targets = player
							.getStorage("olqushi_effect")
							.filter(i => {
								return i.isIn();
							})
							.sortBySeat();
						const num = Math.min(
							player
								.getHistory("useCard", evt => {
									return evt.targets && evt.targets.length;
								})
								.reduce((targets, evt) => {
									targets.addArray(evt.targets);
									return targets;
								}, []).length,
							5
						);
						if (
							targets.length &&
							num > 0 &&
							player.getHistory("useCard", evt => {
								return cards.some(card => get.type2(card) == get.type2(evt.card));
							}).length
						) {
							for (const target of targets) {
								await target.draw(num);
							}
						}
					}
					player.removeSkill("olqushi_effect");
				},
			},
		},
	},
	olweijie: {
		audio: 2,
		enable: ["chooseToUse", "chooseToRespond"],
		filter(event, player) {
			if (
				!game.hasPlayer(target => {
					return get.distance(player, target) == 1 && target.countDiscardableCards(player, "h");
				}) ||
				_status.currentPhase === player ||
				event.olweijie
			) {
				return false;
			}
			return get
				.inpileVCardList(info => {
					const name = info[2];
					return get.type(name) == "basic";
				})
				.some(card => event.filterCard({ name: card[2], nature: card[3], isCard: true }, player, event));
		},
		chooseButton: {
			dialog(event, player) {
				const list = get
					.inpileVCardList(info => {
						const name = info[2];
						return get.type(name) == "basic";
					})
					.filter(card => event.filterCard({ name: card[2], nature: card[3], isCard: true }, player, event));
				return ui.create.dialog("诿解", [list, "vcard"]);
			},
			filter(button, player) {
				return get.event().getParent().filterCard({ name: button.link[2], nature: button.link[3], isCard: true }, player, _status.event.getParent());
			},
			check(button) {
				if (get.event().getParent().type != "phase") {
					return 1;
				}
				return get.event().player.getUseValue({ name: button.link[2], nature: button.link[3], isCard: true });
			},
			backup(links, player) {
				return {
					viewAs: {
						name: links[0][2],
						nature: links[0][3],
						isCard: true,
					},
					filterCard: () => false,
					selectCard: -1,
					log: false,
					async precontent(event, trigger, player) {
						let stop = false;
						const result = await player
							.chooseTarget("请选择一名距离为1的角色", "弃置其一张手牌，若此牌牌名为【" + get.translation(event.result.card.name) + "】，则视为你使用/打出之", (card, player, target) => {
								return get.distance(player, target) == 1 && target.countDiscardableCards(player, "h");
							})
							.set("ai", target => 1 - get.sgn(get.attitude(get.event().player, target)))
							.forResult();
						if (result?.bool) {
							const target = result.targets[0];
							player.logSkill("olweijie", target);
							player.tempBanSkill("olweijie", null, false);
							const result2 = await player
								.discardPlayerCard(target, "h", true)
								.set("prompt2", "若弃置的牌名为【" + get.translation(event.result.card.name) + "】，则视为你使用/打出之")
								.set("ai", button => {
									if (button.link.isKnownBy(get.event().player) && button.link.name == get.event().namex) {
										return 114514;
									}
									return 1 + Math.random();
								})
								.set("namex", event.result.card.name)
								.forResult();
							if (result2?.bool) {
								const card = result2.cards[0];
								if (get.name(card, target) == event.result.card.name) {
									player.popup("洗具");
									stop = true;
								} else {
									player.popup("杯具");
								}
							}
						}
						if (!stop) {
							const evt = event.getParent();
							evt.set("olweijie", true);
							evt.goto(0);
							delete evt.openskilldialog;
							return;
						}
					},
				};
			},
			prompt(links, player) {
				const nature = get.translation(links[0][3]) || "";
				const name = "【" + get.translation(links[0][2]) + "】";
				return "弃置距离为1的一名角色的一张手牌，若此牌牌名为" + name + "，则你视为使用" + nature + name;
			},
		},
		ai: {
			order: 10,
			respondSha: true,
			respondShan: true,
			skillTagFilter(player, tag) {
				const name = tag == "respondSha" ? "sha" : "shan";
				return lib.skill.olweijie.hiddenCard(player, name);
			},
			result: {
				player(player) {
					if (_status.event.dying && get.attitude(player, _status.event.dying) <= 0) {
						return 0;
					}
					return game.hasPlayer(target => {
						if (get.attitude(player, target) > 0) {
							return false;
						}
						return get.distance(player, target) == 1 && target.countCards("h");
					})
						? 1
						: 0;
				},
			},
		},
		hiddenCard(player, name) {
			if (!lib.inpile.includes(name) || _status.currentPhase === player || player.isTempBanned("olweijie")) {
				return false;
			}
			return (
				get.type(name) == "basic" &&
				game.hasPlayer(target => {
					return get.distance(player, target) == 1 && target.countCards("h");
				})
			);
		},
	},
	//胡金定
	
	
	//田畴
	olshandao: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(target => lib.skill.olshandao.filterTarget(null, player, target));
		},
		filterTarget(card, player, target) {
			return target.countCards("hej");
		},
		usable: 1,
		selectTarget: [1, Infinity],
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const wugu = new lib.element.VCard({ name: "wugu", isCard: true });
			const wanjian = new lib.element.VCard({ name: "wanjian", isCard: true });
			const targets = game.filterPlayer(target => {
					if (target == player) {
						return false;
					}
					return !event.targets.includes(target) && player.canUse(wanjian, target, false);
				}),
				targetx = event.targets.sortBySeat();
			let dialog = ["将这些角色的各一张牌置于牌堆顶，然后视为对这些角色使用【五谷丰登】"];
			for (const target of targetx) {
				const name = target == player ? "你" : get.translation(target);
				if (target.countCards("h")) {
					dialog.add('<div class="text center">' + name + "的手牌区</div>");
					if (player.hasSkillTag("viewHandcard", null, target, true) || player == target) {
						dialog.push(target.getCards("h"));
					} else {
						dialog.push([target.getCards("h"), "blank"]);
					}
				}
				if (target.countCards("e")) {
					dialog.addArray(['<div class="text center">' + name + "的装备区</div>", target.getCards("e")]);
				}
				if (target.countCards("j")) {
					dialog.addArray(['<div class="text center">' + name + "的判定区</div>", target.getCards("j")]);
				}
			}
			const { bool, links } = await player
				.chooseButton(dialog, event.targets.length, true)
				.set("filterButton", button => {
					return !ui.selected.buttons.some(but => get.owner(but.link) == get.owner(button.link));
				})
				.set("ai", button => 1 / (get.value(button.link, get.owner(button.link)) || 0.5))
				.forResult();
			if (bool) {
				const cards = links.sort((a, b) => targetx.indexOf(get.owner(a)) - targetx.indexOf(get.owner(b)));
				for (const card of cards) {
					const target = get.owner(card);
					target.$throw(1, 1000);
					await target.lose([card], ui.cardPile, "insert");
				}
				const targety = targetx.filter(target => player.canUse(wugu, target, false));
				if (targety.length) {
					await player.useCard(wugu, targety, false);
				}
				if (targets.length) {
					await player.useCard(wanjian, targets, false);
				}
			}
		},
		ai: {
			order: 9,
			result: { target: 1 },
		},
	},
	//李异
	olchanshuang: {
		audio: 2,
		enable: "phaseUse",
		filterTarget: lib.filter.notMe,
		usable: 1,
		async content(event, trigger, player) {
			const { target } = event;
			const choiceList = ["重铸一张牌", "使用一张【杀】", "弃置两张牌"],
				list = ["重铸", "出杀", "弃牌", "无法选择"];
			let result = [];
			for (let current of [player, target]) {
				let list1 = list.slice(),
					choiceList1 = choiceList.slice();
				list1 = list1.filter(control => {
					if (control == "无法选择") {
						return false;
					}
					if (control == "重铸") {
						return current.countCards("he", card => current.canRecast(card));
					}
					if (control == "出杀") {
						return current.countCards("he", card => card.name == "sha" && current.hasUseTarget(card));
					}
					if (control == "弃牌") {
						return current.countCards("he", card => lib.filter.cardDiscardable(card, current)) > 1;
					}
				});
				choiceList1 = choiceList.filter(control => {
					if (choiceList.indexOf(control) == 0) {
						return current.countCards("he", card => current.canRecast(card));
					}
					if (choiceList.indexOf(control) == 1) {
						return current.countCards("he", card => card.name == "sha" && current.hasUseTarget(card));
					}
					if (choiceList.indexOf(control) == 2) {
						return current.countCards("he", card => lib.filter.cardDiscardable(card, current)) > 1;
					}
				});
				if (list1.length) {
					if (list1.length == 1) {
						result.push(list.indexOf(list1[0]));
					} else {
						let result1 = await current
							.chooseControl(list1)
							.set("ai", () => {
								const current = _status.event.player;
								const controls = _status.event.controls.slice();
								if (controls.includes("出杀") && current.countCards("hs", card => card.name == "sha" && current.hasValueTarget(card))) {
									return "出杀";
								}
								if (controls.includes("重铸")) {
									return "重铸";
								}
								return "弃牌";
							})
							.set("choiceList", choiceList1)
							.forResult();
						if (result1?.control) {
							result.push(list.indexOf(result1.control));
						}
					}
				} else {
					result.push(3);
				}
			}
			player.popup(list[result[0]]);
			target.popup(list[result[1]]);
			for (let current of [player, target]) {
				if (!current.isIn()) {
					continue;
				}
				switch (list[result[current == player ? 0 : 1]]) {
					case "重铸": {
						if (current.countCards("he", card => current.canRecast(card))) {
							let result2 = await current.chooseCard("he", "请重铸一张牌", (card, player) => player.canRecast(card), true).forResult();
							if (result2?.bool && result2?.cards?.length) {
								await current.recast(result2.cards);
							}
						}
						break;
					}
					case "出杀": {
						if (current.hasUsableCard("sha")) {
							await current.chooseToUse({
								prompt: "请使用一张【杀】",
								filterCard(card, player) {
									if (card.name != "sha") {
										return false;
									}
									return lib.filter.filterCard.apply(this, arguments);
								},
								forced: true,
								ai1(card) {
									return _status.event.player.getUseValue(card);
								},
								addCount: false,
							});
						}
						break;
					}
					case "弃牌": {
						if (current.countCards("he", card => lib.filter.cardDiscardable(card, current))) {
							await current.chooseToDiscard("he", 2, true);
						}
						break;
					}
				}
			}
		},
		ai: {
			order(item, player) {
				return get.order({ name: "sha" }, player) - 0.1;
			},
			result: {
				target(player, target) {
					const att = get.attitude(player, target);
					if (
						target.countCards("hs", card => {
							return (
								card.name == "sha" &&
								game.hasPlayer(current => {
									return target.canUse(card, current) && get.effect(current, card, target, target) > 0 && get.effect(current, card, target, player) > 0;
								})
							);
						})
					) {
						return 3;
					}
					if (att > 0) {
						return 2;
					}
					if (!target.countCards("h")) {
						return get.sgn(att) + (att == 0 ? 1 : 0);
					}
					return 0;
				},
			},
		},
		group: "olchanshuang_end",
		subSkill: {
			end: {
				audio: "olchanshuang",
				trigger: { player: "phaseJieshuBegin" },
				filter(event, player) {
					return (
						player.hasHistory("lose", evt => {
							if (evt.type == "discard") {
								var evtx = evt.getl(player);
								return evtx && evtx.cards2.length == 2;
							}
							return evt.getParent(2).name == "recast";
						}) || player.hasHistory("useCard", evt => evt.card.name == "sha")
					);
				},
				forced: true,
				locked: false,
				async content(event, trigger, player) {
					let num = 0;
					if (player.hasHistory("lose", evt => evt.getParent(2).name == "recast")) {
						num++;
					}
					if (player.hasHistory("useCard", evt => evt.card.name == "sha")) {
						num++;
					}
					if (
						player.hasHistory("lose", evt => {
							if (evt.type == "discard") {
								var evtx = evt.getl(player);
								return evtx && evtx.cards2.length == 2;
							}
						})
					) {
						num++;
					}
					if (num && player.countCards("he", card => player.canRecast(card))) {
						let result = await player.chooseCard("he", "请重铸一张牌", (card, player) => player.canRecast(card), true).forResult();
						if (result?.bool && result?.cards?.length) {
							await player.recast(result.cards);
						}
					}
					if (num > 1 && player.countCards("he", card => card.name == "sha" && player.hasUseTarget(card))) {
						await player.chooseToUse({
							prompt: "请使用一张【杀】",
							filterCard(card, player) {
								if (card.name != "sha") {
									return false;
								}
								return lib.filter.filterCard.apply(this, arguments);
							},
							forced: true,
							ai1(card) {
								return _status.event.player.getUseValue(card);
							},
						});
					}
					if (num > 2 && player.countCards("he", card => lib.filter.cardDiscardable(card, player))) {
						await player.chooseToDiscard("he", 2, true);
					}
				},
			},
		},
	},
	olzhanjin: {
		audio: 2,
		locked: true,
		init(player, skill) {
			player.addExtraEquip(skill, "guanshi", true, player => player.hasEmptySlot(1) && lib.card.guanshi);
		},
		onremove(player, skill) {
			player.removeExtraEquip(skill);
		},
		group: "olzhanjin_guanshi",
		subSkill: {
			guanshi: {
				audio: "olzhanjin",
				nobracket: true,
				equipSkill: true,
				trigger: { player: ["shaMiss", "eventNeutralized"] },
				filter(event, player) {
					if (!player.hasEmptySlot(1) || !lib.card.guanshi || player.hasSkillTag("unequip_equip1")) {
						return false;
					}
					if (event.type != "card" || event.card.name != "sha" || !event.target.isIn()) {
						return false;
					}
					return player.countCards("he") >= 2;
				},
				direct: true,
				locked: false,
				async content(event, trigger, player) {
					const next = player
						.chooseToDiscard(get.prompt("olzhanjin_guanshi"), "弃置两张牌，令" + get.translation(trigger.card) + "强制命中", 2, "he")
						.set("ai", function (card) {
							var evt = _status.event.getTrigger();
							if (get.attitude(evt.player, evt.target) < 0) {
								if (player.needsToDiscard()) {
									return 15 - get.value(card);
								}
								if (evt.baseDamage + evt.extraDamage >= Math.min(2, evt.target.hp)) {
									return 8 - get.value(card);
								}
								return 5 - get.value(card);
							}
							return -1;
						})
						.set("complexCard", true);
					next.logSkill = "olzhanjin_guanshi";
					const result = await next.forResult();
					if (result.bool) {
						if (event.triggername == "shaMiss") {
							trigger.untrigger();
							trigger.trigger("shaHit");
							trigger._result.bool = false;
							trigger._result.result = null;
						} else {
							trigger.unneutralize();
						}
					}
				},
				mod: {
					attackRangeBase(player) {
						var num = lib.card?.guanshi?.distance?.attackFrom;
						if (typeof num != "number" || !player.hasEmptySlot(1)) {
							return;
						}
						return Math.max(player.getEquipRange(player.getCards("e")), 1 - num);
					},
				},
				ai: {
					directHit_ai: true,
					skillTagFilter(player, tag, arg) {
						if (player._olzhanjin_guanshi_temp || !player.hasEmptySlot(1) || !lib.card.guanshi || player.hasSkillTag("unequip_equip1")) {
							return;
						}
						player._olzhanjin_guanshi_temp = true;
						var bool =
							get.attitude(player, arg.target) < 0 &&
							arg.card &&
							arg.card.name == "sha" &&
							player.countCards("he", card => {
								return card != arg.card && (!arg.card.cards || !arg.card.cards.includes(card)) && get.value(card) < 5;
							}) > 1;
						delete player._olzhanjin_guanshi_temp;
						return bool;
					},
					effect: {
						target(card, player, target) {
							if (player.hasSkillTag("unequip_equip1")) {
								return;
							}
							if (player == target && get.subtype(card) == "equip1") {
								if (get.equipValue(card) <= get.equipValue({ name: "guanshi" })) {
									return 0;
								}
							}
						},
					},
				},
			},
		},
	},
	//曹宇
	olgongjie: {
		audio: 2,
		trigger: { global: "phaseBegin" },
		filter(event, player) {
			if (!player.countCards("he")) {
				return false;
			}
			let history = player.actionHistory,
				isRound = false;
			history.forEach((evt, index) => {
				if (evt.isRound) {
					isRound = index;
				}
			});
			if (isRound === false) {
				return false;
			}
			for (let num = 0; num < history.length - 1; num++) {
				if (num < isRound || history[num].isSkipped) {
					continue;
				}
				return num == history.length - 1;
			}
			return true;
		},
		direct: true,
		async content(event, trigger, player) {
			var num = player.countCards("he"),
				draws = [];
			var { bool, targets } = await player
				.chooseTarget(get.prompt2("olgongjie"), [1, num], lib.filter.notMe)
				.set("ai", target => get.attitude(_status.event.player, target))
				.forResult();
			if (!bool) {
				return;
			}
			targets = targets.sortBySeat();
			player.logSkill("olgongjie", targets);
			for (var target of targets) {
				var { bool, cards } = await target.gainPlayerCard(player, true, "he").forResult();
				if (bool) {
					draws.add(get.suit(cards[0], player));
				}
			}
			player.draw(draws.length);
		},
	},
	olxiangxv: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			const target = _status.currentPhase;
			if (!target?.isIn() || !player.hasSkill("olxiangxv_in")) {
				return false;
			}
			const num = target.countCards("h") - player.countCards("h");
			if (num == 0 || (num > 0 && player.countCards("h") >= 5)) {
				return false;
			}
			return num > 0 || player.countDisabledSlot(player, "h");
		},
		check(event, player) {
			const target = _status.currentPhase,
				num = target.countCards("h") - player.countCards("h");
			return num > 0 || (num == -2 && player.isDamaged());
		},
		usable: 1,
		logTarget: () => _status.currentPhase,
		async content(event, trigger, player) {
			const target = _status.currentPhase,
				num = target.countCards("h") - player.countCards("h");
			if (num > 0) {
				if (player.countCards("h") < 5) {
					await player.draw(Math.min(5 - player.countCards("h"), num));
				}
			} else {
				const result = await player.chooseToDiscard(-num, "h", true, "allowChooseAll").forResult();
				if (result?.bool && result.cards?.length > 1) {
					if (player.isDamaged()) {
						await player.recover();
					}
				}
			}
		},
		group: "olxiangxv_mark",
		subSkill: {
			mark: {
				charlotte: true,
				trigger: {
					player: "loseAfter",
					global: ["gainAfter", "equipAfter", "addJudgeAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				filter(event, player) {
					if (!_status.currentPhase || !_status.currentPhase.isIn()) {
						return false;
					}
					if (!player.isMinHandcard()) {
						return false;
					}
					const evt = event.getl(player);
					return evt?.player == player && evt?.hs?.length > 0;
				},
				firstDo: true,
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					player.addTempSkill("olxiangxv_in");
				},
			},
			in: { charlotte: true },
		},
	},
	olxiangzuo: {
		audio: 2,
		trigger: { player: "dying" },
		filter(event, player) {
			return player.countCards("he") && game.hasPlayer(target => target != player);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCardTarget({
					prompt: get.prompt2(event.skill),
					filterCard: true,
					selectCard: [1, Infinity],
					filterTarget: lib.filter.notMe,
					position: "he",
					allowChooseAll: true,
					ai1(card) {
						const player = get.event().player;
						if (!ui.selected.targets.length) {
							return 0;
						}
						const target = ui.selected.targets[0];
						if (
							player.hasAllHistory("useSkill", evt => {
								return evt.skill == "olgongjie" && (evt.targets || [evt.target]).includes(target);
							}) &&
							player.hasAllHistory("useSkill", evt => {
								return evt.skill == "olxiangxv" && (evt.targets || [evt.target]).includes(target);
							})
						) {
							if (get.attitude(player, target) > 0) {
								return 1;
							}
							if (player.canSaveCard(card, player)) {
								return 0;
							}
							if (ui.selected.cards.length + player.hp >= player.maxHp) {
								return 0;
							}
							return 20 - get.value(card);
						}
						if (get.attitude(player, target) > 0 && !player.countCards("he", cardx => player.canSaveCard(cardx, player))) {
							return 1;
						}
						return 0;
					},
					ai2(target) {
						const player = get.event().player;
						const goon =
								player.hasAllHistory("useSkill", evt => {
									return evt.skill == "olgongjie" && (evt.targets || [evt.target]).includes(target);
								}) &&
								player.hasAllHistory("useSkill", evt => {
									return evt.skill == "olxiangxv" && (evt.targets || [evt.target]).includes(target);
								}),
							att = get.attitude(player, target);
						if (goon) {
							return 5 * att;
						}
						if (player.countCards("he", cardx => player.canSaveCard(cardx, player)) > 0) {
							return att;
						}
						return 0;
					},
				})
				.forResult();
		},
		limited: true,
		skillAnimation: true,
		animationColor: "water",
		async content(event, trigger, player) {
			const target = event.targets[0],
				cards = event.cards;
			player.awakenSkill(event.name);
			await player.give(cards, target);
			if (
				player.hasAllHistory("useSkill", evt => {
					return evt.skill == "olgongjie" && evt.targets.includes(target);
				}) &&
				player.hasAllHistory("useSkill", evt => {
					return evt.skill == "olxiangxv" && evt.targets.includes(target);
				})
			) {
				await player.recover(cards.length);
			}
		},
		ai: {
			combo: "olgongjie",
		},
	},
	//OL飞扬
	olfeiyang: {
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return (
				player.countCards("h", card => {
					return _status.connectMode || lib.filter.cardDiscardable(card, player);
				}) >= lib.skill.olfeiyang.getNum && player.countCards("j")
			);
		},
		direct: true,
		limited: true,
		getNum: 2,
		//skillAnimation:true,
		//animationColor:'orange',
		async content(event, trigger, player) {
			const result = await player
				.chooseToDiscard(get.prompt2("olfeiyang"), lib.skill.olfeiyang.getNum)
				.set("ai", function (card) {
					var player = _status.event.player;
					if (player.hasSkill("dckanyu", null, false, false) && !player.hasCards("j", card => card.name == "lebu")) {
						return false;
					}
					if (
						player.hasCard(function (card) {
							return (
								get.effect(
									player,
									{
										name: card.viewAs || card.name,
										cards: [card],
									},
									player,
									player
								) < 0
							);
						}, "j")
					) {
						return 9 - get.value(card);
					}
					return 0;
				})
				.set("logSkill", "olfeiyang")
				.forResult();
			if (result.bool) {
				player.awakenSkill(event.name);
				await player.discardPlayerCard(player, "j", true);
			}
		},
	},
	//李婉
	ollianju: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		filter(event, player) {
			var history = player.getHistory("useCard");
			if (!history.length) {
				return false;
			}
			var evt = history[history.length - 1];
			return evt.cards && evt.cards.filterInD("d").length;
		},
		direct: true,
		async content(event, trigger, player) {
			const history = player.getHistory("useCard");
			const evt = history[history.length - 1];
			event.evt = evt;
			const result = await player
				.chooseTarget(get.prompt("ollianju"), "令一名角色获得" + get.translation(evt.cards.filterInD("d")) + "并记录" + get.translation(evt.card.name), lib.filter.notMe)
				.set("ai", target => {
					var player = _status.event.player,
						att = get.attitude(player, target);
					var cards = _status.event.cards;
					if (cards.filter(card => get.name(card, false) == "du").length >= Math.ceil(cards.length / 2)) {
						att *= -1;
					}
					if (target.skipList.includes("phaseUse") || target.hasJudge("lebu")) {
						return att / 20;
					}
					return att;
				})
				.set("cards", evt.cards.filterInD("d"))
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				player.logSkill("oliandui", target);
				await target.gain(evt.cards.filterInD("d"), "gain2");
				player.addSkill("ollianju_effect");
				player.storage.ollianju = evt.card.name;
				player.markSkill("ollianju");
				if (!player.storage.ollianju_effect[target.playerid]) {
					player.storage.ollianju_effect[target.playerid] = [];
				}
				player.storage.ollianju_effect[target.playerid].add(evt.card.name);
			}
		},
		onunmark: true,
		intro: {
			content(storage, player) {
				var str = "当前最后一次记录牌名：" + get.translation(storage);
				if (player.storage.ollianju_effect) {
					for (var i in player.storage.ollianju_effect) {
						var target = game.findPlayer(target => target.playerid == i);
						if (!i) {
							continue;
						}
						str += "<br>";
						str += get.translation(target) + "的下个结束阶段，其可令你获得其本回合使用的最后一张牌对应的所有位于弃牌堆的实体牌";
						str += "，然后若此牌名为" + get.translation(player.storage.ollianju_effect[i]) + "，则你失去1点体力，否则你可以视为使用" + get.translation(player.storage.ollianju_effect[i]);
					}
				}
				return str;
			},
		},
		subSkill: {
			effect: {
				init(player) {
					if (!player.storage.ollianju_effect) {
						player.storage.ollianju_effect = {};
					}
				},
				charlotte: true,
				trigger: { global: ["phaseJieshuBegin", "die"] },
				filter(event, player) {
					return player.storage.ollianju_effect[event.player.playerid];
				},
				direct: true,
				async content(event, trigger, player) {
					if (trigger.name == "phaseJieshu") {
						event.list = player.storage.ollianju_effect[trigger.player.playerid];
					}
					delete player.storage.ollianju_effect[trigger.player.playerid];
					const history = trigger.player.getHistory("useCard");
					const evt = history[history.length - 1];
					event.evt = evt;
					if (trigger.name == "die" || !history.length || !evt.cards || !evt.cards.filterInD("d").length) {
						event.finish();
						return;
					}
					const result = await trigger.player
						.chooseBool(get.prompt("ollianju", player), "令" + get.translation(player) + "获得" + get.translation(evt.cards.filterInD("d")) + (event.list.includes(evt.card.name) ? "，然后" + get.translation(player) + "失去1点体力" : ""))
						.set("choice", get.attitude(trigger.player, player) > 0 && (!event.list.includes(evt.card.name) || player.getHp() > 1))
						.forResult();
					if (result.bool) {
						const cards = evt.cards.filterInD("d");
						trigger.player.line(player);
						await player.gain(cards, "gain2");
						if (event.list.includes(evt.card.name)) {
							await player.loseHp();
						} else {
							const card = {
								name: evt.card.name,
								isCard: true,
							};
							if (player.hasUseTarget(card)) {
								await player.chooseUseTarget(card, false);
							}
						}
					}
				},
			},
		},
	},
	olsilv: {
		audio: 2,
		trigger: {
			player: ["loseAfter", "gainAfter"],
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		filter(event, player) {
			var name = player.storage.ollianju;
			if (!name) {
				return false;
			}
			const list = player.getStorage("olsilv_used");
			if (event.getg) {
				return event.getg(player).some(card => card.name == name) && !list.includes("gain");
			}
			return event.getl(player).cards2.some(card => card.name == name) && !list.includes("lose");
		},
		forced: true,
		async content(event, trigger, player) {
			player.addTempSkill("olsilv_used");
			player.markAuto("olsilv_used", trigger.getg ? "gain" : "lose");
			if (!trigger.visible) {
				let cards;
				const name = player.storage.ollianju;
				if (trigger.getg) {
					cards = trigger.getg(player).filter(card => card.name == name);
				} else {
					cards = trigger.getl(player).cards2.filter(card => card.name == name);
				}
				if (cards.length) {
					player.showCards(cards, get.translation(player) + "发动了【思闾】");
				}
			}
			await player.draw();
		},
		ai: { combo: "ollianju" },
		subSkill: {
			used: { charlotte: true },
		},
	},
	
	
	//丁尚涴
	
	
	//张燕
	olsuji: {
		audio: 2,
		trigger: { global: "phaseUseBegin" },
		filter(event, player) {
			if (!event.player.isDamaged()) {
				return false;
			}
			return player.hasCard(card => {
				if (_status.connectMode) {
					return true;
				}
				return get.color(card) == "black";
			}, "hes");
		},
		direct: true,
		clearTime: true,
		async content(event, trigger, player) {
			const next = player.chooseToUse();
			next.set("openskilldialog", `###${get.prompt("olsuji")}###将一张黑色牌当【杀】使用${player == trigger.player ? "" : `。若${get.translation(trigger.player)}受到了此【杀】的伤害，你获得其一张牌。`}`);
			next.set("norestore", true);
			next.set("_backupevent", "olsuji_backup");
			next.set("addCount", false);
			next.set("logSkill", "olsuji");
			next.set("custom", {
				add: {},
				replace: { window() {} },
			});
			next.backup("olsuji_backup");
			const result = await next.forResult();
			if (result.bool) {
				if (
					trigger.player.isIn() &&
					trigger.player.hasHistory("damage", evt => {
						return evt.card?.storage?.olsuji;
					}) &&
					trigger.player.countGainableCards(player, "he")
				) {
					player.gainPlayerCard(trigger.player, "he", true);
				}
			}
		},
		subSkill: {
			backup: {
				filterCard(card) {
					return get.itemtype(card) == "card" && get.color(card) == "black";
				},
				viewAs: {
					name: "sha",
					storage: { olsuji: true },
				},
				selectCard: 1,
				position: "hes",
				ai1(card) {
					return 5 - get.value(card);
				},
				log: false,
			},
		},
	},
	ollangdao: {
		audio: 2,
		trigger: { player: "useCardToPlayer" },
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			return event.isFirstTarget && event.targets.length == 1 && player.getStorage("ollangdao").length < 3;
		},
		logTarget: "target",
		onremove: true,
		check(event, player) {
			if (get.attitude(player, event.target) > 0) {
				if (
					player.getStorage("ollangdao").includes(1) &&
					game.hasPlayer(current => {
						return player.canUse(event.card, current) && get.effect(current, event.card, player, player) > 0;
					})
				) {
					return event.getRand() < 0.5;
				}
				return false;
			}
			return event.target.getHp() <= 2 || player.getDamagedHp() > 1 || !player.hasCard({ color: "black" }, "hes");
		},
		async content(event, trigger, player) {
			var result = event.result;
			var target = trigger.target;
			var send = function (card, list) {
				var next = game.createEvent("ollangdao_choose", false);
				next.setContent(lib.skill.ollangdao.contentx);
				next.set("card", card);
				next.set("list", list);
				game.resume();
			};
			var sendback = function (result, player) {
				if (!result) {
					result = {};
				}
				if (typeof result.index !== "number" || result.index < 0) {
					result.index = [0, 1, 2].find(i => !event.player.getStorage("ollangdao").includes(i));
				}
				results.push([player, result]);
			};
			var ai_targets = [];
			var results = [];
			var players = [player, target];
			var withme = false,
				withol = false,
				withai = false;
			for (var i = 0; i < players.length; i++) {
				if (_status.connectMode) {
					players[i].showTimer();
				}
				const card = trigger.card,
					list = player.getStorage("ollangdao");
				if (players[i].isOnline()) {
					withol = true;
					players[i].send(send, card, list);
					players[i].wait(sendback);
				} else if (players[i] == game.me) {
					withme = true;
					var next = game.createEvent("ollangdao_choose", false);
					next.setContent(lib.skill.ollangdao.contentx);
					next.set("card", card);
					next.set("list", list);
					if (_status.connectMode) {
						game.me.wait(sendback);
					}
				} else {
					ai_targets.push(players[i]);
				}
			}
			if (ai_targets.length) {
				for (var i = 0; i < ai_targets.length; i++) {
					if (players.includes(ai_targets[i])) {
						var target = ai_targets[i];
						var list = [0, 1, 2].removeArray(player.getStorage("ollangdao"));
						var index = list[0];
						if (get.attitude(target, player) < 0) {
							if (
								!game.hasPlayer(current => {
									return !trigger.targets.includes(current) && player.canUse(trigger.card, current) && get.effect(current, trigger.card, player, target) < 0;
								})
							) {
								list.removeArray([0, 2]);
							}
							if (player.getStorage("ollangdao").includes(2)) {
								list.remove(0);
							}
						} else {
							if (
								!game.hasPlayer(current => {
									return !trigger.targets.includes(current) && player.canUse(trigger.card, current) && get.effect(current, trigger.card, player, target) > 0;
								})
							) {
								list.remove(1);
							}
							if (!list.includes(1)) {
								list.remove(0);
							}
						}
						if (list.length) {
							index = list.randomGet();
						}
						sendback({ index: index }, target);
						ai_targets.splice(i--, 1);
					}
				}
				if (ai_targets.length) {
					ai_targets.randomSort();
					setTimeout(function () {
						event.interval = setInterval(
							function () {
								var target = ai_targets.shift();
								var list = [0, 1, 2].removeArray(player.getStorage("ollangdao"));
								var index = list[0];
								if (get.attitude(target, player) < 0) {
									if (
										!game.hasPlayer(current => {
											return !trigger.targets.includes(current) && player.canUse(trigger.card, current) && get.effect(current, trigger.card, player, target) < 0;
										})
									) {
										list.removeArray([0, 2]);
									}
									if (player.getStorage("ollangdao").includes(2)) {
										list.remove(0);
									}
								} else {
									if (
										!game.hasPlayer(current => {
											return !trigger.targets.includes(current) && player.canUse(trigger.card, current) && get.effect(current, trigger.card, player, target) > 0;
										})
									) {
										list.remove(1);
									}
									if (!list.includes(1)) {
										list.remove(0);
									}
								}
								if (list.length) {
									index = list.randomGet();
								}
								sendback({ index: index }, target);
								if (!ai_targets.length) {
									clearInterval(event.interval);
									if (withai) {
										game.resume();
									}
								}
							},
							_status.connectMode ? 750 : 75
						);
					}, 500);
				}
			}
			if (withme) {
				result = await next.forResult();
				if (_status.connectMode) {
					game.me.unwait(result, game.me);
				} else {
					if (!result) {
						result = {};
					}
					if (typeof result.index !== "number" || result.index < 0) {
						result.index = [0, 1, 2].find(i => !event.player.getStorage("ollangdao").includes(i));
					}
					results.push([player, result]);
				}
			}
			if (withol && !event.resultOL) {
				await game.pause();
			}
			if (ai_targets.length > 0) {
				withai = true;
				await game.pause();
			}
			if (_status.connectMode) {
				for (var i of [player, target]) {
					i.hideTimer();
				}
			}
			var chosenCount = [0, 0, 0];
			results.sort((a, b) => lib.sort.seat(a[0], b[0]));
			const card = trigger.card;
			player.when("useCardAfter").step(async (event, trigger, player) => {
				const dieEvts = game.getGlobalHistory("everything", evt => evt.name == "die");
				if (
					trigger.card == card &&
					!game.hasPlayer2(current => {
						for (const evt of dieEvts) {
							if (evt.player != current) {
								continue;
							}
							const evtx = evt.getParent(2);
							if (evtx.name != "damage") {
								continue;
							}
							if (evtx.card && evtx.card == card) {
								return true;
							}
						}
						return false;
					}, true)
				) {
					const toRemove = card.storage.ollangdao_remove;
					const list = [0, 1, 2].filter(i => (toRemove >> i) & 1);
					if (!list.length) {
						return;
					}
					player.markAuto("ollangdao", list);
					game.log(
						player,
						"移去了",
						"#g【狼蹈】",
						"的",
						"#y选项" +
							list
								.map(i => {
									return get.cnNumber(i + 1, true);
								})
								.join("、")
					);
				}
			});
			if (!trigger.card.storage) {
				trigger.card.storage = {};
			}
			if (!trigger.card.storage.ollangdao_remove) {
				trigger.card.storage.ollangdao_remove = 0;
			}
			var config = [
				["伤害+1", "fire"],
				["目标+1", "wood"],
				["不能响应", "water"],
			];
			for (var res of results) {
				var target = res[0],
					result = res[1];
				if (!target || !result) {
					continue;
				}
				var ind = result.index;
				var conf = config[ind];
				trigger.card.storage.ollangdao_remove |= 1 << ind;
				target.popup(conf[0], conf[1]);
				game.log(target, "选择令", trigger.card, `#g${conf[0]}`);
				chosenCount[ind]++;
			}
			game.delay();
			var extraBaseDamage = chosenCount[0],
				extraTargetNum = chosenCount[1],
				directHit = chosenCount[2];
			trigger.getParent().baseDamage += extraBaseDamage;
			if (directHit) {
				trigger.directHit.addArray(game.players);
			}
			if (extraTargetNum <= 0) {
				event.finish();
				return;
			}
			result = await player
				.chooseTarget(`狼蹈：为${get.translation(trigger.card)}额外指定至多${get.cnNumber(extraTargetNum)}个目标`, (card, player, target) => {
					return !_status.event.targets.includes(target) && player.canUse(_status.event.card, target);
				})
				.set("targets", trigger.targets)
				.set("ai", target => {
					var player = _status.event.player;
					return get.effect(target, _status.event.card, player, player);
				})
				.set("card", trigger.card)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					game.delayex();
				}
				var targets = result.targets;
				player.line(targets);
				trigger.targets.addArray(targets);
				game.log(targets, "也成为了", trigger.card, "的目标");
			}
		},
		async contentx(event, trigger, player) {
			const name = get.translation(event.card);
			const choices = [],
				choiceList = [`令${name}伤害基数+1`, `令${name}可以多选择一个目标`, `令${name}不可被响应`];
			[0, 1, 2].forEach((item, index) => {
				if (event.list.includes(item)) {
					choiceList[index] = `<span style="text-decoration: line-through; opacity:0.5; ">${choiceList[index]}</span>`;
				} else {
					choices.push(`选项${get.cnNumber(index + 1, true)}`);
				}
			});
			const result = await game.me
				.chooseControl(choices)
				.set("prompt", "狼蹈：请选择一项")
				.set("choiceList", choiceList)
				.set("ai", () => {
					return _status.event.controls.randomGet();
				})
				.forResult();
			event.result = { index: ["选项一", "选项二", "选项三"].indexOf(result.control) };
		},
		intro: {
			content: (storage, player) => `已移除选项${storage.map(i => get.cnNumber(i + 1, true)).join("、")}`,
		},
	},
	//张既
	
	
	//费祎
	
	
	//吕伯奢
	olfushi: {
		audio: 2,
		trigger: { global: "useCardAfter" },
		filter(event, player) {
			return event.player.isIn() && event.card.name == "sha" && event.cards && event.cards.filterInD().length && get.distance(player, event.player) <= 1;
		},
		forced: true,
		locked: false,
		logTarget: "player",
		async content(event, trigger, player) {
			player.addToExpansion({ cards: trigger.cards.filterInD(), animate: "gain2", gaintag: ["olfushi"] });
		},
		marktext: "豕",
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		group: "olfushi_wusheng",
		subSkill: {
			wusheng: {
				enable: "chooseToUse",
				filter(event, player) {
					return player.getExpansions("olfushi").length && event.filterCard({ name: "sha", isCard: true }, player, event);
				},
				chooseButton: {
					dialog(event, player) {
						return ui.create.dialog('###缚豕###<div class="text center">将任意“缚豕”牌置入弃牌堆并摸等量的牌，视为使用一张【杀】并执行等量项</div>', player.getExpansions("olfushi"), [["额外目标", "伤害-1", "伤害+1"], "tdnodes"], "hidden");
					},
					filter(button) {
						const cards = ui.selected.buttons.filter(button => typeof button.link == "object");
						if (cards.length >= 3 && typeof button.link == "string") {
							return false;
						}
						return true;
					},
					select: [2, Infinity],
					filterOk: () => {
						if (!ui.selected.buttons.length) {
							return false;
						}
						const controls = ui.selected.buttons.filter(button => typeof button.link == "string");
						const cards = ui.selected.buttons.filter(button => typeof button.link == "object");
						if (cards.length >= 3) {
							const dialog = get.event().dialog;
							if (dialog && dialog.buttons) {
								dialog.buttons.forEach(button => {
									if (typeof button.link != "string") {
										return;
									}
									button.classList.remove("selectable");
									button.classList.remove("selected");
									ui.selected.buttons.remove(button);
								});
							}
							return true;
						}
						return cards.length == controls.length;
					},
					check(button) {
						const player = get.player();
						const card = new lib.element.VCard({ name: "sha", isCard: true });
						const targets = game.filterPlayer(target => {
							return player.canUse(card, target);
						});
						const num0 = targets.filter(target => get.effect(target, card, player, player) > 0).length;
						if (num0 <= 0) {
							return 0;
						}
						const num1 = Math.max(0, num0 - 1);
						const num2 = targets.length - num1;
						const num3 = player.getExpansions("olfushi").length;
						let list;
						if ((num1 > 0 && num2 > 0) || (num1 == 0 && num2 == 0)) {
							switch (num3) {
								case 1:
									list = [["额外目标", "伤害+1"].randomGet()];
									break;
								case 2:
									list = [["额外目标", "伤害+1"].randomGet(), "伤害-1"];
									break;
								default:
									list = ["额外目标", "伤害-1", "伤害+1"];
									break;
							}
						} else if (num2 == 0) {
							switch (num3) {
								case 1:
									list = ["伤害+1"];
									break;
								case 2:
									list = ["额外目标", "伤害+1"];
									break;
								default:
									list = ["额外目标", "伤害-1", "伤害+1"];
									break;
							}
						} else if (num1 == 0) {
							switch (num3) {
								case 1:
									list = ["伤害+1"];
									break;
								default:
									list = ["伤害-1", "伤害+1"];
									break;
							}
						}
						if (typeof button.link == "string") {
							if (list.includes(button.link)) {
								return 114514;
							}
							return -1;
						} else {
							const cards = ui.selected.buttons.filter(button => typeof button.link == "object");
							if ((list.length == 3 && (player.getHp() <= 2 || cards.length < num3 - 1)) || cards.length < list.length) {
								return 1 / (get.value(button.link) || 0.5);
							}
							return -1;
						}
					},
					backup(links, player) {
						var cards = links.filter(button => typeof button == "object");
						var controls = links.filter(button => typeof button == "string");
						if (!controls.length) {
							controls = ["额外目标", "伤害-1", "伤害+1"];
						}
						return {
							audio: "olfushi",
							selectCard: -1,
							position: "x",
							cards: cards,
							controls: controls,
							filterCard(card) {
								return lib.skill.olfushi_wusheng_backup.cards.includes(card);
							},
							viewAs: {
								name: "sha",
								isCard: true,
							},
							log: false,
							async precontent(event, trigger, player) {
								var cards = lib.skill.olfushi_wusheng_backup.cards.slice();
								var controls = lib.skill.olfushi_wusheng_backup.controls.slice();
								player.logSkill("olfushi");
								event.result.card = new lib.element.VCard(lib.skill.olfushi_wusheng_backup.viewAs);
								event.result.cards = [];
								player.loseToDiscardpile(cards);
								player.draw(cards.length);
								event.result.card.storage.olfushi_buff = controls;
								player.addTempSkill("olfushi_buff");
							},
						};
					},
					prompt(links, player) {
						let controls = links.filter(button => typeof button == "string");
						if (!controls.length) {
							controls = ["额外目标", "伤害-1", "伤害+1"];
						}
						return `请选择【杀】的目标（${controls.join("、")}）`;
					},
				},
				ai: {
					order(item, player) {
						return get.order({ name: "sha" }) + 0.1;
					},
					result: { player: 1 },
					respondSha: true,
					skillTagFilter(player, tag, arg) {
						if (arg == "respond") {
							return false;
						}
						if (!player.getExpansions("olfushi").length) {
							return false;
						}
					},
				},
			},
			buff: {
				charlotte: true,
				trigger: { player: ["useCard2", "useCardToPlayered"] },
				filter(event, player, name) {
					if (!event.card.storage || !event.card.storage.olfushi_buff) {
						return false;
					}
					if (name == "useCard2") {
						return true;
					}
					return event.getParent().triggeredTargets3.length == event.targets.length && event.card.storage.olfushi_buff.length > 1 && event.card.storage.olfushi_buff.includes("伤害-1") && !event.targets.some(target => !event.targets.includes(target.getPrevious()) && !event.targets.includes(target.getNext()));
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					if (event.triggername == "useCardToPlayered") {
						if (trigger.getParent().addCount !== false) {
							trigger.getParent().addCount = false;
							if (player.stat[player.stat.length - 1].card.sha > 0) {
								player.stat[player.stat.length - 1].card.sha--;
							}
						}
						game.log(trigger.card, "不计入次数");
						event.finish();
						return;
					}
					const list = trigger.card.storage.olfushi_buff;
					event.list = list;
					const canBeAddedTargets = game.filterPlayer(target => {
						return !trigger.targets.includes(target) && player.canUse(trigger.card, target);
					});
					let result;
					if (!list.includes("额外目标") || !canBeAddedTargets.length) {
						event._result = { bool: false };
						result = event._result;
					} else if (canBeAddedTargets.length == 1) {
						event._result = { bool: true, targets: canBeAddedTargets };
						result = event._result;
					} else {
						result = await player
							.chooseTarget(
								"请选择" + get.translation(trigger.card) + "的额外目标",
								function (card, player, target) {
									var trigger = _status.event.getTrigger();
									return !trigger.targets.includes(target) && player.canUse(trigger.card, target);
								},
								true
							)
							.set("ai", function (target) {
								var player = _status.event.player;
								return get.attitude(player, target);
							})
							.forResult();
					}
					if (result.bool) {
						const targets = result.targets.sortBySeat();
						player.line(targets);
						trigger.targets.addArray(targets);
						game.log(targets, "成为了", trigger.card, "的额外目标");
					}
					if (!event.list.includes("伤害-1")) {
						event._result = { bool: false };
						result = event._result;
					} else if (trigger.targets.length == 1) {
						event._result = { bool: true, targets: trigger.targets.slice() };
						result = event._result;
					} else {
						result = await player
							.chooseTarget(
								"请选择" + get.translation(trigger.card) + "伤害-1的目标",
								function (card, player, target) {
									var trigger = _status.event.getTrigger();
									return trigger.targets.includes(target);
								},
								true
							)
							.set("animate", false)
							.set("ai", function (target) {
								var player = _status.event.player;
								return get.attitude(player, target);
							})
							.forResult();
					}
					if (result.bool) {
						const target = result.targets[0];
						//player.line(target);
						//game.log(trigger.card, "对", target, "的伤害-1");
						player.addTempSkill("olfushi_buff2");
						player.initStorage("olfushi_buff2", []);
						player.getStorage("olfushi_buff2").push([target, trigger.card]);
					}
					if (!event.list.includes("伤害+1")) {
						event.finish();
						return;
					} else if (trigger.targets.length == 1) {
						event._result = { bool: true, targets: trigger.targets.slice() };
						result = event._result;
					} else {
						result = await player
							.chooseTarget(
								"请选择" + get.translation(trigger.card) + "伤害+1的目标",
								function (card, player, target) {
									var trigger = _status.event.getTrigger();
									return trigger.targets.includes(target);
								},
								true
							)
							.set("animate", false)
							.set("ai", function (target) {
								var player = _status.event.player;
								return get.damageEffect(target, player, player);
							})
							.forResult();
					}
					if (result.bool) {
						const target = result.targets[0];
						//player.line(target);
						//game.log(trigger.card, "对", target, "的伤害+1");
						player.addTempSkill("olfushi_buff3");
						player.initStorage("olfushi_buff3", []);
						player.getStorage("olfushi_buff3").push([target, trigger.card]);
					}
				},
			},
			buff2: {
				charlotte: true,
				onremove: true,
				trigger: { source: "damageBegin2" },
				filter(event, player) {
					return event.card && player.getStorage("olfushi_buff2").some(info => info[0] == event.player && info[1] == event.card);
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					trigger.num--;
				},
				ai: {
					effect: {
						target(card, player, target) {
							if (player.hasSkillTag("jueqing", false, target)) {
								return;
							}
							if (!card || !player.getStorage("olfushi_buff2").includes(card)) {
								return;
							}
							var num = get.tag(card, "damage");
							if (num) {
								if (num > 1) {
									return 0.5;
								}
								return 0;
							}
						},
					},
				},
			},
			buff3: {
				charlotte: true,
				onremove: true,
				trigger: { source: "damageBegin1" },
				filter(event, player) {
					return event.card && player.getStorage("olfushi_buff3").some(info => info[0] == event.player && info[1] == event.card);
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					trigger.num++;
				},
			},
			wusheng_backup: {},
		},
	},
	oldongdao: {
		mode: ["doudizhu"],
		zhuanhuanji: true,
		mark: true,
		marktext: "☯",
		intro: {
			content(storage) {
				if (storage) {
					return "农民的回合结束时，其可以进行一个额外回合";
				}
				return "农民的回合结束时，你可以令地主进行一个额外回合";
			},
		},
		audio: 2,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			return event.player.identity == "fan";
		},
		direct: true,
		async content(event, trigger, player) {
			const target = player.storage.oldongdao ? trigger.player : game.zhu;
			event.target = target;
			const target2 = player.storage.oldongdao ? trigger.player : player;
			event.target2 = target2;
			const result = await target2
				.chooseBool(get.prompt("oldongdao"), "令" + get.translation(target) + "进行一个额外回合")
				.set("ai", () => {
					var event = _status.event.getParent();
					return get.attitude(event.target2, event.target) > 0;
				})
				.forResult();
			if (result.bool) {
				player.logSkill("oldongdao");
				event.target2.line(target);
				player.changeZhuanhuanji("oldongdao");
				target.insertPhase();
			}
		},
	},
	//OL陆郁生
	
	
	//曹羲
	olgangshu: {
		audio: 2,
		trigger: {
			player: "useCardAfter",
		},
		filter(event, player) {
			return get.type2(event.card, false) != "basic";
		},
		getInfo: player => {
			if (!player.storage.olgangshu_buff) {
				player.storage.olgangshu_buff = [0, 0, 0];
			}
			return player.storage.olgangshu_buff;
		},
		direct: true,
		group: "olgangshu_reset",
		async content(event, trigger, player) {
			const info = lib.skill.olgangshu.getInfo(player);
			const result = await player
				.chooseControl("攻击范围(" + info[0] + ")", "摸牌数(" + info[1] + ")", "使用杀的上限(" + info[2] + ")", "cancel2")
				.set("prompt", get.prompt("olgangshu"))
				.set("prompt2", '<div class="text center">令以下一个数值+1（每项至多+5）：<br>1.攻击范围；<br>2.下个摸牌阶段的摸牌数；<br>3.使用【杀】的次数上限。</div>')
				.set("ai", () => {
					return _status.event.choice;
				})
				.set(
					"choice",
					(function () {
						var info = lib.skill.olgangshu.getInfo(player);
						if (info[1] == 0) {
							return 1;
						}
						if (
							info[2] < 5 &&
							player.hasCard(card => {
								return get.name(card) == "sha" && player.hasValueTarget(card);
							}, "hs") &&
							!player.getCardUsable("sha")
						) {
							return 2;
						}
						if (
							info[0] < 5 &&
							!game.hasPlayer(current => {
								return player.inRange(current) && get.effect(current, { name: "sha" }, player, player) > 0;
							})
						) {
							return 0;
						}
						var rand = Math.random();
						var list = [0, 1, 2].filter(i => info[i] < 5);
						if (!list.length) {
							return "cancel2";
						}
						if (rand < 0.2 && list.includes(0)) {
							return 0;
						}
						if (rand < 0.7 && list.includes(1)) {
							return 1;
						}
						if (rand < 1.0 && list.includes(2)) {
							return 2;
						}
						return list.randomGet();
					})()
				)
				.forResult();
			if (result.control != "cancel2") {
				player.logSkill("olgangshu");
				player.addSkill("olgangshu_buff");
				info[result.index] = Math.min(5, info[result.index] + 1);
				game.log(player, "的", result.control.slice(0, result.control.indexOf("(")), "#y+1");
				player.markSkill("olgangshu_buff");
				lib.skill.olgangshu.subSkill.buff.init(player);
			}
		},
		ai: {
			threaten: 3,
		},
		subSkill: {
			buff: {
				audio: "olgangshu",
				init(player) {
					let info = lib.skill.olgangshu.getInfo(player);
					player.addTip("olgangshu_buff", "刚述 " + info.slice().join(" "));
				},
				charlotte: true,
				onremove(player, skill) {
					delete player.storage[skill];
					player.removeTip(skill);
				},
				trigger: { player: "phaseDrawBegin2" },
				forced: true,
				filter(event, player) {
					var info = lib.skill.olgangshu.getInfo(player);
					if (!info[1]) {
						return false;
					}
					return !event.numFixed;
				},
				async content(event, trigger, player) {
					const info = lib.skill.olgangshu.getInfo(player);
					trigger.num += info[1];
					info[1] = 0;
					player.markSkill("olgangshu_buff");
				},
				mod: {
					attackRange(player, range) {
						var info = lib.skill.olgangshu.getInfo(player);
						if (info) {
							return range + info[0];
						}
					},
					cardUsable(card, player, num) {
						if (card.name != "sha") {
							return;
						}
						var info = lib.skill.olgangshu.getInfo(player);
						if (info) {
							return num + info[2];
						}
					},
				},
				mark: true,
				intro: {
					markcount(storage, player) {
						var info = lib.skill.olgangshu.getInfo(player);
						var str = "";
						info.forEach(num => (str += parseFloat(num)));
						return str;
					},
					content(storage, player) {
						var info = lib.skill.olgangshu.getInfo(player);
						var str = "";
						if (info[0] > 0) {
							str += "<li>攻击范围+" + info[0];
						}
						if (info[1] > 0) {
							str += "<li>下个摸牌阶段摸牌数+" + info[1];
						}
						if (info[2] > 0) {
							str += "<li>使用【杀】的次数上限+" + info[2];
						}
						return str;
					},
				},
			},
			reset: {
				audio: "olgangshu",
				trigger: {
					global: ["shaMiss", "eventNeutralized"],
				},
				filter(event, player) {
					if (event.type != "card") {
						return false;
					}
					var responder;
					if (event.name == "sha") {
						responder = event.target;
					} else {
						responder = event._neutralize_event.player;
					}
					return player == responder;
				},
				forced: true,
				locked: false,
				async content(event, trigger, player) {
					player.removeSkill("olgangshu_buff");
					game.log(player, "重置了", "#g【刚述】", "的数值");
				},
			},
		},
	},
	oljianxuan: {
		audio: 2,
		trigger: {
			player: "damageEnd",
		},
		direct: true,
		async content(event, trigger, player) {
			const info = lib.skill.olgangshu.getInfo(player);
			const list = [];
			list.add(player.getAttackRange());
			list.add(2 + info[1]);
			list.add(player.getCardUsable("sha", true));
			list.sort();
			const str = list.join("、").replace(/(.*)、/, "$1或");
			event.list = list;
			const result = await player
				.chooseTarget(get.prompt("oljianxuan"), "令一名角色摸一张牌，然后若其手牌数为" + str + "，其重复此流程")
				.set("ai", target => {
					var list = _status.event.list;
					var player = _status.event.player;
					var att = get.attitude(player, target);
					if (att <= 0) {
						return 0;
					}
					var num = target.countCards("h") + 1;
					var value = 1;
					while (true) {
						if (list.includes(num)) {
							value++;
							num++;
						} else {
							break;
						}
					}
					return value + att / 10;
				})
				.set("list", list)
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				event.target = target;
				player.logSkill("oljianxuan", target);
				if (player != target) {
					player.addExpose(0.15);
				}
			} else {
				event.finish();
				return;
			}
			while (true) {
				await event.target.draw();
				if (!event.list.includes(event.target.countCards("h"))) {
					break;
				}
			}
		},
		ai: {
			combo: "olgangshu",
			maixie: true,
		},
	},
	//OL彭羕
	
	
	//OL牵招
	
	
	//牛金
	olcuorui: {
		audio: "cuorui",
		trigger: {
			global: "phaseBefore",
			player: "enterGame",
			target: "useCardToTargeted",
		},
		filter(event, player) {
			if (event.name == "useCardToTargeted") {
				return get.type(event.card) == "delay" && !player.hasSkill("olcuorui_skip");
			}
			return (event.name != "phase" || game.phaseNumber == 0) && player.countCards("h") < Math.min(8, game.countPlayer());
		},
		forced: true,
		async content(event, trigger, player) {
			if (trigger.name === "useCardToTargeted") {
				player.skip("phaseJudge");
				player.addTempSkill("olcuorui_skip", { player: "phaseJudgeSkipped" });
			} else {
				player.drawTo(Math.min(8, game.countPlayer()));
			}
		},
		ai: {
			effect: {
				target_use(card, player, target) {
					if (get.type(card) == "delay") {
						return 0.1;
					}
				},
			},
		},
		subSkill: {
			skip: {
				mark: true,
				intro: { content: "跳过下个判定阶段" },
			},
		},
	},
	//何进
	olmouzhu: {
		audio: "mouzhu",
		inherit: "mouzhu",
		async content(event, trigger, player) {
			const target = event.target;
			if (!player.isIn() || !target.countGainableCards(player, "h")) {
				return;
			}
			await target.chooseToGive(player, "h", true);
			if (!player.isIn() || player.countCards("h") <= target.countCards("h")) {
				return;
			}
			let list = ["sha", "juedou"].filter(name => target.hasUseTarget(get.autoViewAs({ name }, []))),
				result;
			if (!list.length) {
				return;
			} else if (list.length == 1) {
				result = { control: list[0] };
			} else {
				result = await target
					.chooseControl(list)
					.set("prompt", "谋诛：视为使用一张【杀】或【决斗】。")
					.set("ai", function (event, player) {
						return player.getUseValue(get.autoViewAs({ name: "sha" }, [])) >= player.getUseValue(get.autoViewAs({ name: "juedou" }, [])) ? "sha" : "juedou";
					})
					.forResult();
			}
			if (result?.control) {
				await target.chooseUseTarget({ name: result.control, isCard: true }, true);
			}
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					if (
						get.attitude(target, player) > 0 &&
						game.hasPlayer(function (current) {
							if (current == target) {
								return false;
							}
							for (var card of [{ name: "sha" }, { name: "juedou" }]) {
								if (target.canUse(card, current) && get.effect(current, card, target, player) > 0 && get.effect(current, card, target, target) > 0) {
									return true;
								}
							}
							return false;
						}) &&
						target.countCards("h") < player.countCards("h") + 2
					) {
						return 3;
					}
					if (!target.hasValueTarget({ name: "sha" }) && !target.hasValueTarget({ name: "juedou" })) {
						return -2;
					}
					if (target.countCards("h") + 1 > player.countCards("h")) {
						return -2;
					}
					var canSave = function (player, target) {
						return target.hp + player.countCards("hs", card => player.canSaveCard(card, target)) > 1 + ((get.mode() == "identity" && target.identity == "zhu") || (get.mode() == "guozhan" && get.is.jun(target)));
					};
					if (target.hasValueTarget({ name: "sha" })) {
						var aimx = game
							.filterPlayer(current => {
								return target.canUse({ name: "sha" }, current) && get.effect(current, { name: "sha" }, target, target) > 0;
							})
							.sort((a, b) => get.effect(b, { name: "sha" }, target, target) - get.effect(a, { name: "sha" }, target, target))[0];
						if (aimx && get.effect(aimx, { name: "sha" }, target, player) < 0 && get.effect(aimx, { name: "sha" }, target, aimx) < 0 && !canSave(player, aimx)) {
							return 0;
						}
					}
					if (target.hasValueTarget({ name: "juedou" })) {
						var aimy = game
							.filterPlayer(current => {
								return target.canUse({ name: "juedou" }, current) && get.effect(current, { name: "juedou" }, target, target) > 0;
							})
							.sort((a, b) => get.effect(b, { name: "juedou" }, target, target) - get.effect(a, { name: "juedou" }, target, target))[0];
						if (aimy && get.effect(aimy, { name: "juedou" }, target, player) < 0 && get.effect(aimy, { name: "sha" }, target, aimy) < 0 && !canSave(player, aimy)) {
							return 0;
						}
					}
					return -1;
				},
			},
		},
	},
	olyanhuo: {
		audio: "yanhuo",
		trigger: { player: "die" },
		forceDie: true,
		filter(event, player) {
			if (!event.source || !event.source.isIn() || !event.source.countCards("he")) {
				return false;
			}
			return player.countCards("he") > 0;
		},
		check(event, player) {
			return get.effect(event.source, { name: "guohe_copy2" }, player, player) > 0;
		},
		logTarget: "source",
		skillAnimation: true,
		animationColor: "thunder",
		async content(event, trigger, player) {
			player.discardPlayerCard({ target: trigger.source, position: "he", selectButton: [1, player.countCards("he")], forced: true }).set("forceDie", true);
		},
	},
	//韩遂
	
	
	//段颎
	olsaogu: {
		audio: 2,
		zhuanhuanji: true,
		mark: true,
		marktext: "☯",
		intro: {
			content(storage) {
				if (storage) {
					return "转换技。①出牌阶段，你可以摸一张牌。②结束阶段，你可以弃置一张牌，令一名其他角色摸一张牌。";
				}
				return "转换技。①出牌阶段，你可以弃置两张牌（不能包含你本阶段弃置过的花色），然后使用其中的【杀】。②结束阶段，你可以弃置一张牌，令一名其他角色弃置两张牌，然后其使用弃置的【杀】。";
			},
		},
		onChooseToUse(event) {
			if (!game.online && !event.olsaogu) {
				var list = [],
					player = event.player;
				var evtx = event.getParent("phaseUse");
				player.getHistory("lose", evt => {
					if (evt.type == "discard" && evt.getParent("phaseUse") == evtx) {
						list.addArray(evt.cards2);
					}
				});
				event.set("olsaogu", list);
			}
		},
		enable: "phaseUse",
		filter(event, player) {
			var storage = player.storage.olsaogu;
			if (storage) {
				return true;
			}
			return (
				player.getDiscardableCards(player, "he").filter(card => {
					if (event.olsaogu && event.olsaogu.some(cardx => get.suit(cardx, false) == get.suit(card, player))) {
						return false;
					}
					return true;
				}).length > 1
			);
		},
		filterCard(card, player) {
			if (player.storage.olsaogu) {
				return false;
			}
			if (_status.event.olsaogu && _status.event.olsaogu.some(cardx => get.suit(cardx, false) == get.suit(card, player))) {
				return false;
			}
			return true;
		},
		selectCard() {
			var player = _status.event.player;
			return player.storage.olsaogu ? -1 : 2;
		},
		position: "he",
		check(card) {
			const player = get.player(),
				event = get.event();
			if (card.name == "sha") {
				if (event.getStepCache("useShaValue") === undefined) {
					event.putStepCache("useShaValue", player.getUseValue("sha", true, false));
				}
				return event.getStepCache("useShaValue") > 0 ? 10 : -1;
			}
			return 6 - get.value(card);
		},
		prompt() {
			var player = _status.event.player;
			var storage = player.storage.olsaogu;
			if (storage) {
				return "摸一张牌";
			}
			var list = _status.event.olsaogu,
				str = "";
			if (list && list.length) {
				var text = "",
					suits = list
						.reduce(function (list, card) {
							return (list.add(get.suit(card, false)), list);
						}, [])
						.sort((a, b) => lib.suit.indexOf(b) - lib.suit.indexOf(a));
				for (var i = 0; i < suits.length; i++) {
					text += get.translation(suits[i]);
				}
				str += "（不能弃置" + text + "花色的牌）";
			}
			return "弃置两张牌" + str + "，然后使用其中的【杀】";
		},
		async content(event, trigger, player) {
			player.changeZhuanhuanji("olsaogu");
			if (!event.cards.length) {
				await player.draw();
			} else {
				const cardx = event.cards.filter(card => card.name == "sha");
				if (cardx.length) {
					const next = game.createEvent("olsaogu_chooseToUseSha");
					next.player = player;
					next.cards = cardx;
					next.setContent(lib.skill.olsaogu.chooseToUseSha);
				}
			}
		},
		ai: {
			order(item, player) {
				return get.order({ name: "sha" }, player) - 0.2;
			},
			result: {
				player(player) {
					var storage = player.storage.olsaogu;
					if (storage) {
						return 1;
					}
					if (
						player.getDiscardableCards(player, "he").filter(card => {
							if (card.name != "sha") {
								return false;
							}
							if (_status.event.olsaogu && _status.event.olsaogu.some(cardx => get.suit(cardx, false) == get.suit(card, player))) {
								return false;
							}
							return true;
						}).length
					) {
						return 1;
					}
					return 0;
				},
			},
		},
		group: "olsaogu_effect",
		subSkill: {
			effect: {
				trigger: { player: "phaseJieshuBegin" },
				filter(event, player) {
					if (_status.connectMode) {
						return player.countCards("he");
					}
					return player.countDiscardableCards(player, "he");
				},
				direct: true,
				async content(event, trigger, player) {
					const list = [];
					player.getHistory("lose", evt => {
						if (evt.type == "discard" && evt.getParent("phaseJieshu").name == "phaseJieshu") {
							list.addArray(evt.cards2);
						}
					});
					event.list = list;
					let str;
					const storage = player.storage.olsaogu;
					if (storage) {
						str = "弃置一张牌，令一名其他角色摸一张牌。";
					} else {
						str = "弃置一张牌，令一名其他角色弃置两张牌（不能包含你本阶段弃置过的花色），然后其使用弃置的【杀】。";
						if (list.length) {
							let text = "";
							const suits = list
								.reduce(function (list, card) {
									return (list.add(get.suit(card, false)), list);
								}, [])
								.sort((a, b) => lib.suit.indexOf(b) - lib.suit.indexOf(a));
							for (let i = 0; i < suits.length; i++) {
								text += get.translation(suits[i]);
							}
							str += "<br>本阶段已弃置过" + text + "花色的牌。";
						}
					}
					const result = await player
						.chooseCardTarget({
							prompt: get.prompt("olsaogu"),
							prompt2: str,
							filterTarget(card, player, target) {
								return player != target && target.countCards("he") > 1;
							},
							filterCard: lib.filter.cardDiscardable,
							position: "he",
							complexCard: true,
							complexSelect: true,
							ai1(card) {
								var player = _status.event.player;
								if (!player.storage.olsaogu && _status.event.list.some(cardx => get.suit(cardx, false) == get.suit(card, player))) {
									return 7 - get.value(card);
								}
								return 5 - get.value(card);
							},
							ai2(target) {
								var player = _status.event.player;
								var att = get.attitude(player, target);
								if (player.storage.olsaogu) {
									return att;
								}
								var list = _status.event.list.slice();
								if (ui.selected.cards.length) {
									list.addArray(ui.selected.cards);
								}
								var cards = target.getCards("he", card => {
									if (card.name != "sha" || list.some(cardx => get.suit(cardx, false) == get.suit(card, target))) {
										return false;
									}
									return (
										lib.filter.cardDiscardable(card, target) &&
										game.hasPlayer(function (current) {
											if (!current.canUse(card, target, false)) {
												return false;
											}
											return get.effect(current, card, target, target) > 0 && get.effect(current, card, target, player) > 0;
										})
									);
								});
								if (cards.length && att > 0) {
									return (
										Math.sqrt(Math.min(2, cards.length)) *
										cards.reduce(function (num, card) {
											var players = game.filterPlayer(current => target.canUse(card, current, false));
											players.sort((a, b) => get.effect(b, card, target, target) * get.effect(b, card, target, player) - get.effect(a, card, target, target) * get.effect(a, card, target, player));
											return (num = get.effect(players[0], card, target, target) * get.effect(players[0], card, target, player));
										}, 0)
									);
								}
								return (
									get.effect(target, { name: "guohe_copy2" }, player, player) *
									Math.sqrt(
										Math.min(
											2,
											target.getDiscardableCards(player, "he").filter(card => {
												return !list.some(cardx => get.suit(cardx, false) == get.suit(card, target));
											}).length
										)
									)
								);
							},
						})
						.set("list", list)
						.forResult();
					if (result.bool) {
						const cards = result.cards,
							target = result.targets[0];
						player.logSkill("olsaogu", target);
						const discardNext = player.discard(cards);
						if (player.storage.olsaogu) {
							await discardNext;
							await target.draw();
							event.finish();
							return;
						} else {
							event.target = target;
							const list = result.cards.slice();
							player.getHistory("lose", evt => {
								if (evt.type == "discard" && evt.getParent("phaseJieshu").name == "phaseJieshu") {
									list.addArray(evt.cards2);
								}
							});
							const cards = target.getCards("he", card => {
								return lib.filter.cardDiscardable(card, target) && !list.some(cardx => get.suit(cardx, false) == get.suit(card, target));
							});
							if (cards.length) {
								let text = "";
								const suits = list
									.reduce(function (list, card) {
										return (list.add(get.suit(card, false)), list);
									}, [])
									.sort((a, b) => lib.suit.indexOf(b) - lib.suit.indexOf(a));
								for (let i = 0; i < suits.length; i++) {
									text += get.translation(suits[i]);
								}
								const chooseNext = target
									.chooseToDiscard(
										"he",
										"扫谷：弃置两张牌（不能弃置" + text + "花色的牌），然后使用其中的【杀】",
										function (card, player) {
											var list = _status.event.list;
											return !list.some(cardx => get.suit(cardx, false) == get.suit(card, player));
										},
										Math.min(cards.length, 2),
										true
									)
									.set("ai", function (card) {
										var player = _status.event.player;
										if (card.name == "sha" && player.hasValueTarget(card)) {
											return 10;
										}
										return -get.value(card);
									})
									.set("list", list)
									.set("complexCard", true);
								await discardNext;
								const result2 = await chooseNext.forResult();
								if (result2.bool) {
									const cards = result2.cards.filter(card => card.name == "sha");
									if (cards.length) {
										const next = game.createEvent("olsaogu_chooseToUseSha");
										next.player = event.target;
										next.cards = cards;
										next.setContent(lib.skill.olsaogu.chooseToUseSha);
									}
								}
							} else {
								await discardNext;
								event.finish();
								return;
							}
						}
					} else {
						event.finish();
						return;
					}
				},
			},
		},
		async chooseToUseSha(event, trigger, player) {
			event.cards2 = event.cards.filter(i => get.position(i, true) == "d" && player.hasUseTarget(i));
			if (!event.cards2.length) {
				event.finish();
				return;
			}
			while (true) {
				let result;
				if (event.cards2.length == 1) {
					event._result = { bool: true, links: event.cards2 };
					result = event._result;
				} else {
					result = await player
						.chooseButton(["扫谷：请使用其中的【杀】", event.cards2], true)
						.set("filterButton", button => {
							return _status.event.player.hasUseTarget(button.link, false);
						})
						.set("ai", button => {
							return _status.event.player.getUseValue(button.link);
						})
						.forResult();
				}
				if (result.bool) {
					const card = result.links[0];
					event.cards2.remove(card);
					player.$gain2(card, false);
					await game.delayx();
					await player.chooseUseTarget(true, card, false);
				} else {
					event.finish();
					return;
				}
				if (!event.cards2.length) {
					break;
				}
			}
		},
	},
	//OL周群
	oltianhou: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		async content(event, trigger, player) {
			player.removeSkill("oltianhou_expire");
			let cards = get.cards(3, true);
			await game.cardsGotoOrdering(cards);
			if (player.countCards("h") > 0) {
				const hs = player.getCards("h");
				const result = await player
					.chooseToMove("天候：请选择你要交换的牌（靠左的为牌堆顶第一张）")
					.set("filterMove", (from, to, moved) => {
						return typeof to != "number";
					})
					.set("list", [
						["牌堆顶", cards, "牌堆顶"],
						["手牌", player.getCards("h")],
					])
					.set("processAI", list => {
						const player = get.player(),
							cards = list[0][1].concat(list[1][1]).sort(function (a, b) {
								return get.value(a) - get.value(b);
							}),
							cards2 = cards.splice(0, player.countCards("h"));
						return [cards2, cards];
					})
					.forResult();
				const { moved } = result;
				if (moved?.length) {
					const [top, hand] = moved;
					const ordering = top.filter(i => hs.includes(i));
					const gain = hand.filter(i => cards.includes(i));
					cards = top.slice();
					player.$throw(ordering.length, 1000);
					await player.lose(ordering, ui.ordering);
					game.log(player, `从牌堆顶获得了${get.cnNumber(gain.length)}张牌`);
					await player.gain(gain, "draw");
				}
			}
			await game.cardsGotoPile(cards.filterInD().reverse(), "insert");
			cards = get.cards(3, true);
			const result = await player
				.chooseButton({
					createDialog: [`天候：请选择要展示的牌`, cards],
					forced: true,
					ai(button) {
						const card = button.link;
						const suit = get.suit(card);
						if (suit === "heart") {
							return (
								1 /
								game.countPlayer(current => {
									if (player !== current && !game.hasPlayer(tar => tar.hp - current.hp > 1)) {
										return get.sgnAttitude(player, current);
									}
									return 0;
								})
							);
						}
						if (suit == "club") {
							return (
								1 /
								game.countPlayer(current => {
									if (player !== current && (current.hp < 2 || !game.hasPlayer(tar => current.hp - tar.hp > 1))) {
										return get.sgnAttitude(player, current);
									}
									return 0;
								})
							);
						}
						return 1 / get.rand(1, game.countPlayer());
					},
				})
				.forResult();
			const { links } = result;
			if (!links?.length) {
				return;
			}
			const [card] = links;
			await player.showCards(card, get.translation(player) + "发动了【天候】");
			const suit = get.suit(card, false),
				skill = "oltianhou_" + suit;
			if (!lib.skill.oltianhou.derivation.includes(skill)) {
				return;
			} else {
				event.weather_skill = skill;
				const result = await player
					.chooseTarget({
						forced: true,
						prompt: "令一名角色获得技能【" + get.translation(skill) + "】",
						prompt2: get.translation(skill + "_info"),
						ai(target) {
							return get.attitude(_status.event.player, target);
						},
					})
					.forResult();
				if (result.bool && result.targets?.length) {
					const target = result.targets[0];
					player.line(target, "green");
					player.addTempSkill("oltianhou_expire", { player: "dieAfter" });
					game.broadcastAll(function (bg) {
						_status.tempBackground = bg;
						game.updateBackground();
					}, event.weather_skill + "_bg");
					await target.addAdditionalSkills("oltianhou_" + player.playerid, event.weather_skill);
					game.addVideo("skill", player, ["oltianhou", [true, event.weather_skill + "_bg"]]);
				}
			}
		},
		video(player, info) {
			if (info[0]) {
				_status.tempBackground = info[1];
			} else {
				delete _status.tempBackground;
			}
			game.updateBackground();
		},
		derivation: ["oltianhou_spade", "oltianhou_heart", "oltianhou_club", "oltianhou_diamond"],
		subSkill: {
			expire: {
				charlotte: true,
				onremove(player) {
					var key = "oltianhou_" + player.playerid,
						players = game.players.concat(game.dead);
					for (var current of players) {
						current.removeAdditionalSkill(key);
					}
					game.removeGlobalSkill("oltianhou_" + player.playerid + "_ai");
					game.broadcastAll(function () {
						delete _status.tempBackground;
						game.updateBackground();
					});
					game.addVideo("skill", player, ["oltianhou", [false]]);
				},
			},
			spade: {
				audio: true,
				mark: true,
				marktext: "雨",
				intro: {
					content: "锁定技。其他角色造成火属性伤害时，取消之；一名角色受到雷属性伤害后，所有与其座次相邻的角色失去1点体力。",
				},
				trigger: { global: "damageEnd" },
				forced: true,
				filter(event) {
					return event.hasNature("thunder") && lib.skill.oltianhou_spade.logTarget(event).length > 0;
				},
				logTarget(event) {
					var list = [];
					if (!event.player.isIn()) {
						return [];
					}
					if (event.player.getNext().isIn()) {
						list.push(event.player.getNext());
					}
					if (event.player.getPrevious().isIn()) {
						list.add(event.player.getPrevious());
					}
					return list.sortBySeat(_status.currentPhase);
				},
				async content(event, trigger, player) {
					var targets = lib.skill.oltianhou_spade.logTarget(trigger);
					for (var i of targets) {
						await i.loseHp();
					}
					await game.delayex();
				},
				group: "oltianhou_miehuo",
				global: "oltianhou_spade_ai",
			},
			spade_ai: {
				ai: {
					effect: {
						player(card, player, target, current) {
							if (((typeof card == "object" && game.hasNature(card, "fire")) || get.tag(card, "fireDamage")) && !player.hasSkill("oltianhou_spade")) {
								return "zeroplayertarget";
							}
							if ((typeof card == "object" && game.hasNature(card, "thunder")) || get.tag(card, "thunderDamage")) {
								var list = lib.skill.oltianhou_spade.logTarget({ player: target });
								var eff = list.reduce(function (eff, current) {
									eff += get.effect(current, { name: "losehp" }, player, player) / get.attitude(player, player);
								}, 0);
								return [1, eff];
							}
						},
					},
				},
			},
			miehuo: {
				audio: "oltianhou_spade",
				trigger: { global: "damageBegin2" },
				forced: true,
				logTarget: "source",
				filter(event, player) {
					return event.hasNature("fire") && event.source && event.source.isIn() && event.source != player;
				},
				async content(event, trigger, player) {
					trigger.cancel();
				},
			},
			heart: {
				audio: true,
				mark: true,
				marktext: "暑",
				intro: {
					content: "锁定技。其他角色的结束阶段开始时，若其体力值为全场最大，则其失去1点体力。",
				},
				trigger: { global: "phaseJieshuBegin" },
				forced: true,
				filter(event, player) {
					return player != event.player && event.player.isIn() && event.player.isMaxHp();
				},
				logTarget: "player",
				async content(event, trigger, player) {
					await event.targets[0].loseHp();
				},
				global: "oltianhou_heart_ai",
			},
			heart_ai: {
				mod: {
					aiOrder(player, card, num) {
						if (
							num > 0 &&
							_status.event &&
							_status.event.type == "phase" &&
							!player.hasSkill("oltianhou_heart") &&
							get.tag(card, "recover") &&
							!player.isMaxHp() &&
							player.needsToDiscard() <= 1 &&
							!game.hasPlayer(function (current) {
								return current.hp - player.hp > 1;
							}) &&
							get.effect(player, { name: "losehp" }, player, player) < 0
						) {
							return 0;
						}
					},
				},
			},
			club: {
				audio: true,
				mark: true,
				marktext: "霜",
				intro: {
					content: "锁定技。其他角色的结束阶段开始时，若其体力值为全场最小，则其失去1点体力。",
				},
				trigger: { global: "phaseJieshuBegin" },
				forced: true,
				filter(event, player) {
					return player != event.player && event.player.isIn() && event.player.isMinHp();
				},
				logTarget: "player",
				async content(event, trigger, player) {
					await event.targets[0].loseHp();
				},
				global: "oltianhou_club_ai",
			},
			club_ai: {
				ai: {
					nokeep: true,
					skillTagFilter(player, tag, arg) {
						return _status.event && _status.event.type == "phase" && (!arg || (arg.card && get.name(arg.card) === "tao")) && !player.hasSkill("oltianhou_club") && player.isMinHp() && get.effect(player, { name: "losehp" }, player, player) < 0;
					},
				},
			},
			diamond: {
				audio: true,
				mark: true,
				marktext: "雾",
				intro: {
					content: "锁定技。其他角色使用【杀】指定与其座次不相邻唯一目标时，则其判定。若判定结果的点数大于此【杀】，则此【杀】对其无效。",
				},
				trigger: { global: "useCardToPlayer" },
				forced: true,
				filter(event, player) {
					if (event.card.name != "sha" || event.player == player || event.targets.length != 1 || !event.player.isIn()) {
						return false;
					}
					return event.target != event.player.getNext() && event.target != event.player.getPrevious();
				},
				logTarget: "player",
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					const num = get.number(trigger.card);
					event.num = num;
					const result = await target
						.judge(card => {
							var num = get.number(card),
								num2 = _status.event.getParent("oltianhou_diamond").num;
							return num > num2 ? -4 : 4;
						})
						.set("judge2", result => {
							if (result.bool == false) {
								return true;
							}
							return false;
						})
						.forResult();
					if (!result.bool) {
						trigger.getParent().all_excluded = true;
						trigger.untrigger();
					}
				},
				global: "oltianhou_diamond_ai",
			},
			diamond_ai: {
				ai: {
					effect: {
						player(card, player, target) {
							if (get.name(card) == "sha" && !player.hasSkill("oltianhou_diamond") && target != player.getNext() && target != player.getPrevious()) {
								let num = get.number(card),
									max = _status.aiyh_MAXNUM || 13;
								return [num / max, 0, num / max, 0];
							}
						},
					},
				},
			},
		},
	},
	olchenshuo: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget({
					prompt: get.prompt2(event.skill),
					filterTarget(card, player, target) {
						return target.countCards("h") > 0;
					},
					ai(target) {
						const player = get.player();
						return 2 - (target == player ? -0.5 : get.sgnAttitude(player, target)) + Math.random();
					},
				})
				.forResult();
		},
		hasSame(info, card) {
			if (info.type == get.type2(card, false)) {
				return true;
			}
			if (info.suit != "none" && info.suit == get.suit(card, false)) {
				return true;
			}
			if (typeof info.number == "number" && info.number > 0 && info.number == get.number(card, false)) {
				return true;
			}
			return info.length == get.cardNameLength(card);
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const result = await target
				.chooseCard({
					position: "h",
					prompt: `谶说：展示一张手牌，然后${get.translation(player)}展示并获得牌堆顶的牌`,
					ai(card) {
						const att = get.attitude(get.player(), get.event().sourcex);
						if (get.type(card) == "basic") {
							if (att > 0) {
								return 1 + Math.random();
							}
							return Math.random() - 0.5;
						}
						return Math.random();
					},
					forced: true,
				})
				.set("sourcex", player)
				.forResult();
			if (!result.cards?.length) {
				return;
			}
			const {
				cards: [card],
			} = result;
			await target.showCards([card], get.translation(player) + "发动了【谶说】");
			const cardInfo = {
				type: get.type2(card, player),
				suit: get.suit(card, player),
				number: get.number(card, player),
				length: get.cardNameLength(card),
			};
			event.forceDie = true;
			event.includeOut = true;
			const cards = [];
			while (true) {
				const judgestr = get.translation(player) + "展示的第" + get.cnNumber(cards.length + 1, true) + "张【谶说】牌";
				const cardsx = get.cards();
				const result = await player
					.showCards(cardsx, judgestr, true)
					.set("clearArena", false)
					.set("log", (cards, player) => [player, "亮出了牌堆顶的", cards])
					.forResult();
				if (!result?.cards) {
					return;
				}
				cards.addArray(result.cards);
				if (cards.length >= 3 || !player.isIn() || cards.some(cardx => !lib.skill.olchenshuo.hasSame(cardInfo, cardx))) {
					game.broadcastAll(function () {
						ui.clear();
					});
					player.$gain2(cards, true);
					const owner = get.owner(card);
					if (get.position(card) == "h" && owner != player) {
						cards.push(card);
						owner?.$give(card, player);
					}
					await player.gain(cards);
					break;
				}
			}
		},
	},
	//OL文钦
	olguangao: {
		audio: 2,
		trigger: {
			global: "useCard2",
		},
		filter(event, player) {
			var card = event.card;
			if (card.name != "sha") {
				return false;
			}
			if (event.player == player) {
				return game.hasPlayer(current => {
					return current.isIn() && !event.targets.includes(current) && player.canUse(card, current);
				});
			}
			return event.player.isIn() && !event.targets.includes(player) && event.player.canUse(card, player);
		},
		direct: true,
		async content(event, trigger, player) {
			let result;
			if (trigger.player == player) {
				result = await player
					.chooseTarget(get.prompt("olguangao"), "为" + get.translation(trigger.card) + "额外指定一个目标。然后若你手牌数为偶数，你摸一张牌并令此牌对任意目标无效。", (card, player, target) => {
						return !_status.event.sourcex.includes(target) && player.canUse(_status.event.card, target);
					})
					.set("sourcex", trigger.targets)
					.set("ai", function (target) {
						var player = _status.event.player;
						if (player.countCards("h") % 2 == 0) {
							return true;
						}
						var eff = get.effect(target, _status.event.card, player, player);
						if (
							player.hasSkill("olxieju") &&
							player.isPhaseUsing() &&
							!player.getStat().skill.olxieju &&
							get.attitude(player, target) > 0 &&
							!game.hasGlobalHistory("useCard", evt => {
								return evt.targets && evt.targets.includes(target);
							})
						) {
							return 6 + eff;
						}
						return eff;
					})
					.set("card", trigger.card)
					.forResult();
			} else {
				result = await trigger.player
					.chooseBool("是否发动" + get.translation(player) + "的【犷骜】？", "令其成为" + get.translation(trigger.card) + "的额外目标。然后若其手牌数为偶数，其摸一张牌并令此牌对任意目标无效。")
					.set("ai", () => {
						return _status.event.bool;
					})
					.set(
						"bool",
						(function () {
							var att = get.attitude(trigger.player, player);
							if (player.countCards("h") % 2 == 0) {
								if (att > 0) {
									return true;
								}
								return false;
							}
							if (get.effect(player, trigger.card, trigger.player, trigger.player) > 0) {
								return true;
							}
							return false;
						})()
					)
					.forResult();
			}
			if (result.bool) {
				let target = result.targets && result.targets[0];
				if (!target) {
					target = player;
					trigger.player.logSkill("olguangao", player);
				} else {
					player.logSkill("olguangao", target);
				}
				trigger.targets.add(target);
				await game.delayex();
			} else {
				event.finish();
				return;
			}
			if (player.countCards("h") % 2 == 0) {
				await player.draw();
				const result2 = await player
					.chooseTarget("犷骜：令此杀对其任意个目标无效", [1, Infinity], (card, player, target) => {
						return _status.event.targetsx.includes(target);
					})
					.set("ai", target => {
						const evt = _status.event.getTrigger(),
							player = _status.event.player;
						return -get.effect(target, evt.card, evt.player, player);
					})
					.set("targetsx", trigger.targets)
					.forResult();
				if (result2.bool) {
					player.line(result2.targets);
					trigger.excluded.addArray(result2.targets);
				}
			} else {
				event.finish();
				return;
			}
		},
	},
	olhuiqi: {
		audio: 2,
		trigger: {
			global: "phaseEnd",
		},
		juexingji: true,
		forced: true,
		skillAnimation: true,
		animationColor: "thunder",
		derivation: "olxieju",
		filter(event, player) {
			const targets = [];
			game.getGlobalHistory("useCard", evt => {
				if (evt.targets?.length) {
					targets.addArray(evt.targets);
				}
			});
			return targets.length == 3 && targets.includes(player);
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			if (player.isDamaged()) {
				await player.recover();
			}
			await player.addSkills("olxieju");
			player.insertPhase();
		},
	},
	olxieju: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return event.olxieju?.length;
		},
		onChooseToUse(event) {
			if (!event.olxieju && !game.online) {
				const targets = [];
				game.getGlobalHistory("useCard", evt => {
					if (evt.targets?.length) {
						targets.addArray(evt.targets);
					}
				});
				event.set("olxieju", targets);
			}
		},
		filterTarget(card, player, target) {
			return get.event().olxieju.includes(target) && target.hasUseTarget({ name: "sha" }, true, false);
		},
		selectTarget: [1, Infinity],
		async content(event, trigger, player) {
			await event.target.chooseUseTarget({ name: "sha" }, "偕举：视为使用一张【杀】", true, false);
		},
		ai: {
			order: 1,
			result: {
				target(player, target) {
					var val = target.getUseValue({ name: "sha" }, true);
					return Math.sign(val);
				},
			},
		},
	},
	//郝普
	olzhenying: {
		audio: 2,
		enable: "phaseUse",
		usable: 2,
		filter(event, player) {
			return game.hasPlayer(current => {
				return lib.skill.olzhenying.filterTarget(null, player, current);
			});
		},
		filterTarget(card, player, target) {
			return player != target && target.countCards("h") <= player.countCards("h");
		},
		async content(event, trigger, player) {
			let result;
			var send = function () {
				var next = game.createEvent("olzhenying_adjust", false);
				next.setContent(lib.skill.olzhenying.contentx);
				game.resume();
			};
			var sendback = function (result, player) {
				if (!result && typeof result !== "number") {
					result = player.getCards("h");
					if (!result.length) {
						result = 0;
					}
				}
				event.results.push([player, result]);
			};
			event.ai_targets = [];
			event.results = [];
			const { target } = event;
			let players = [player, target];
			for (let i = 0; i < players.length; i++) {
				if (_status.connectMode) {
					players[i].showTimer();
				}
				if (players[i].isOnline()) {
					event.withol = true;
					players[i].send(send);
					players[i].wait(sendback);
				} else if (players[i] == game.me) {
					event.withme = true;
					var next = game.createEvent("olzhenying_adjust", false);
					next.setContent(lib.skill.olzhenying.contentx);
					if (_status.connectMode) {
						game.me.wait(sendback);
					}
				} else {
					event.ai_targets.push(players[i]);
				}
			}
			if (event.ai_targets.length) {
				for (let i = 0; i < event.ai_targets.length; i++) {
					if (players.includes(event.ai_targets[i])) {
						const target = event.ai_targets[i];
						let cards = target.getCards("h");
						cards = cards.sort((a, b) => {
							return get.value(b) - get.value(a);
						});
						let beginInd = 1;
						let endInd = 2;
						const eff = get.effect(player, { name: "juedou" }, target, target),
							eff2 = get.effect(target, { name: "juedou" }, player, target);
						const att = get.attitude(player, target);
						if (att > 0 || eff2 > 0) {
							if (cards.length <= 2) {
								cards = 2 - cards.length;
							} else {
								beginInd = 2;
								endInd = 2;
							}
						} else {
							if (get.value(cards, target) <= 5 && !target.isZhu) {
								if (eff > 0 && Math.random() < 0.65) {
									beginInd = 0;
									endInd = 1;
								}
							}
						}
						if (typeof cards != "number") {
							cards = cards.slice([beginInd, endInd].randomGet(), cards.length);
						}
						sendback(cards, target);
						event.ai_targets.splice(i--, 1);
					}
				}
				if (event.ai_targets.length) {
					event.ai_targets.randomSort();
					setTimeout(function () {
						event.interval = setInterval(
							function () {
								var target = event.ai_targets.shift();
								var cards = target.getCards("h");
								cards = cards.sort((a, b) => {
									return get.value(b) - get.value(a);
								});
								var beginInd = 1;
								var endInd = 2;
								var eff = get.effect(player, { name: "juedou" }, target, target),
									eff2 = get.effect(target, { name: "juedou" }, player, target);
								var att = get.attitude(player, target);
								if (att > 0 || eff2 > 0) {
									if (cards.length <= 2) {
										cards = 2 - cards.length;
									} else {
										beginInd = 2;
										endInd = 2;
									}
								} else {
									if (get.value(cards, target) <= 5 && !target.isZhu) {
										if (eff > 0 && Math.random() < 0.65) {
											beginInd = 0;
											endInd = 1;
										}
									}
								}
								if (typeof cards != "number") {
									cards = cards.slice([beginInd, endInd].randomGet(), cards.length);
								}
								sendback(cards, target);
								if (!event.ai_targets.length) {
									clearInterval(event.interval);
									if (event.withai) {
										game.resume();
									}
								}
							},
							_status.connectMode ? 750 : 75
						);
					}, 500);
				}
			}
			if (event.withme) {
				await next;
				result = next.result || event._result;
				if (_status.connectMode) {
					game.me.unwait(result, game.me);
				} else {
					if (!result && typeof result !== "number") {
						result = game.me.getCards("h");
						if (!result.length) {
							result = 0;
						}
					}
					event.results.push([game.me, result]);
				}
			}
			if (event.withol && !event.resultOL) {
				await game.pause();
			}
			if (event.ai_targets.length > 0) {
				event.withai = true;
				await game.pause();
			}
			if (_status.connectMode) {
				for (const i of [player, target]) {
					i.hideTimer();
				}
			}
			const lose_list = [];
			const draw_list = [];
			event.results.sort((a, b) => lib.sort.seat(a[0], b[0]));
			for (const res of event.results) {
				const target = res[0],
					cardsx = res[1];
				if (!target || !cardsx) {
					continue;
				}
				if (typeof cardsx === "number") {
					draw_list.push([target, cardsx]);
				} else if (cardsx.length) {
					lose_list.push([target, cardsx]);
				}
			}
			if (lose_list.length) {
				await game
					.loseAsync({
						lose_list: lose_list,
					})
					.setContent("discardMultiple");
			}
			if (draw_list.length) {
				for (const list of draw_list) {
					const target = list[0],
						num = list[1];
					await target.draw(num, "nodelay");
				}
			}
			await game.delay();
			const num1 = player.countCards("h"),
				num2 = target.countCards("h");
			if (num1 == num2) {
				event.finish();
				return;
			}
			players = [player, target];
			if (num2 < num1) {
				players.reverse();
			}
			const card = {
				name: "juedou",
				isCard: true,
			};
			if (players[0].canUse(card, players[1])) {
				await players[0].useCard(card, players[1]);
			}
		},
		async contentx(event, trigger, player) {
			let result;
			let cards;
			const me = game.me;
			event.player = me;
			const num = me.countCards("h");
			if (num >= 2) {
				const cards = me.getCards("h", card => {
					return lib.filter.cardDiscardable(card, me, "olzhenying");
				});
				if (cards.length < num - 2) {
					event._result = { cards: cards };
					result = event._result;
				} else {
					result = await me
						.chooseCard("镇荧：请将手牌弃置至至多两张", [num - 2, num], true, (card, player, target) => {
							return lib.filter.cardDiscardable(card, player, "olzhenying");
						})
						.forResult();
				}
			} else {
				const choices = ["零", "一", "二"];
				result = await me
					.chooseControl(choices)
					.set("prompt", "镇荧：请选择要将手牌调整至的张数")
					.set("ai", () => {
						return [0, 1, 2].randomGet();
					})
					.forResult();
				const num1 = result.index;
				const len = me.countCards("h");
				if (len > num1) {
					const cards = me.getCards("h", card => {
						return lib.filter.cardDiscardable(card, me, "olzhenying");
					});
					if (num1 == 0 || cards.length < len - num1) {
						event._result = { cards: cards };
						result = event._result;
					} else {
						result = await me
							.chooseCard("镇荧：请将手牌弃置至" + get.cnNumber(num1) + "张", len - num1, true, (card, player, target) => {
								return lib.filter.cardDiscardable(card, player, "olzhenying");
							})
							.forResult();
					}
				} else {
					event._result = { cards: num1 - len };
					result = event._result;
				}
			}
			if (result && result.cards) {
				cards = result.cards;
			}
			event.result = cards;
		},
		ai: {
			order(item, player) {
				if (
					game.hasPlayer(current => {
						return current.countCards("h") < player.countCards("h");
					})
				) {
					return 3;
				}
				return 7;
			},
			result: {
				player(player, target) {
					var delt = 2 - player.countCards("h");
					return Math.sqrt(Math.abs(delt)) * Math.sign(delt) + 0.1;
				},
				target(player, target) {
					if (get.attitude(player, target) > 0 && target.countCards("h") + player.countCards("h") <= 3) {
						return 1;
					}
					return get.sgn(get.effect(target, { name: "juedou" }, player, target)) * 1.2;
				},
			},
		},
	},
	//OL孟达
	
	//OL新改王朗
	
	//OL刘老板
	
	
	
	//卢氏
	olzhuyan: {
		audio: 2,
		trigger: { player: "phaseDiscardEnd" },
		init(player) {
			player.addSkill("olzhuyan_record");
		},
		onremove: ["olzhuyan_true", "olzhuyan_false"],
		filter(event, player) {
			return game.hasPlayer(current => {
				return [true, false].some(bool => !player.getStorage("olzhuyan_" + bool).includes(current) && lib.skill.olzhuyan.getNum(current, bool));
			});
		},
		getNum(player, status) {
			if (!_status.olzhuyan || !_status.olzhuyan[player.playerid]) {
				return 0;
			}
			let num = _status.olzhuyan[player.playerid][status ? 1 : 0];
			if (status) {
				let no = num > 5;
				num -= player.countCards("h");
				if (no) {
					num = Math.min(0, num);
				}
			} else {
				num -= player.hp;
				if (num + player.hp < 1) {
					num = 1 - player.hp;
				}
			}
			return num;
		},
		getMap(player) {
			const map = {};
			for (const bool of [true, false]) {
				const targeted = player.getStorage("olzhuyan_" + bool);
				game.countPlayer(current => {
					if (targeted.includes(current)) {
						return false;
					}
					if (!map[current.playerid]) {
						map[current.playerid] = [];
					}
					map[current.playerid][bool ? 1 : 0] = lib.skill.olzhuyan.getNum(current, bool);
				});
			}
			return map;
		},
		async cost(event, trigger, player) {
			const map = get.info(event.skill).getMap(player);
			const targetprompt = (map, target) => {
				const list = map[target.playerid] || [];
				let str = "";
				for (let i = 0; i < 2; i++) {
					if (list[i] === undefined) {
						str += "--";
					} else {
						str += (list[i] > 0 ? "+" : "") + list[i];
					}
					str += "/";
				}
				return str.slice(0, -1);
			};
			const func = (targetprompt, map) => {
				game.countPlayer(target => {
					let text = targetprompt(map, target);
					target.prompt("体力值" + text.replaceAll("/", "<br>手牌数"));
				});
			};
			if (event.player == game.me) {
				func(targetprompt, map);
			} else if (event.isOnline()) {
				player.send(func, targetprompt, map);
			}
			event.result = await player
				.chooseTarget(get.prompt(event.skill), "令一名角色将{体力值/手牌数}调整至与其上个结束阶段相同(“--”表示已对其发动过该分支)", (card, player, target) => {
					const list = get.event().map[target.playerid];
					return list && (list[0] || list[1]);
				})
				.set("map", map)
				.set("ai", target => {
					const list = get.event().map[target.playerid];
					const att = get.attitude(get.player(), target);
					const v1 = list[0],
						v2 = get.sgn(list[1]) * Math.sqrt(Math.abs(list[1]));
					return Math[att > 0 ? "max" : "min"](v1, v2) * att;
				})
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const map = get.info(event.name).getMap(player);
			const list = map[target.playerid];
			const choices = ["体力值", "手牌数"];
			let result;
			if (list[0] && list[1]) {
				result = await player
					.chooseControl(choices)
					.set("choiceList", ["令" + get.translation(target) + (list[0] > 0 ? "回复" : "失去") + Math.abs(list[0]) + "点体力" + (list[0] < 0 ? "（至多失去至1）" : ""), "令" + get.translation(target) + (list[1] > 0 ? "摸" : "弃置") + get.cnNumber(Math.abs(list[1])) + "张" + (list[1] > 0 ? "" : "手") + "牌" + (list[1] > 0 ? "（至多摸至5）" : "")])
					.set("prompt", "驻颜：请选择一项")
					.set("ai", () => _status.event.choice)
					.set(
						"choice",
						(() => {
							const v1 = list[0],
								v2 = get.sgn(list[1]) * Math.sqrt(Math.abs(list[1]));
							if (get.attitude(player, target) > 0) {
								return v1 > v2 ? 0 : 1;
							}
							return v1 > v2 ? 1 : 0;
						})()
					)
					.forResult();
			} else {
				result = { index: list[0] ? 0 : 1 };
			}
			const ind = result.index;
			player.markAuto("olzhuyan_" + Boolean(ind), [target]);
			let num = map[target.playerid][ind];
			if (ind == 0) {
				if (num > 0) {
					await target.recover(num);
				} else {
					await target.loseHp(Math.min(target.hp - 1, -num));
				}
			} else {
				if (num > 0) {
					num = Math.min(5 - target.countCards("h"), num);
					if (num > 0) {
						await target.draw(num);
					}
				} else {
					num = -num;
					if (target.countCards("h")) {
						await target.chooseToDiscard(num, true).set("prompt", "驻颜：请弃置" + get.cnNumber(Math.abs(num)) + "张手牌", "allowChooseAll");
					}
				}
			}
		},
		subSkill: {
			record: {
				trigger: { global: ["phaseJieshuAfter", "phaseBefore", "enterGame"] },
				lastDo: true,
				charlotte: true,
				forced: true,
				popup: false,
				forceDie: true,
				filter(event, player) {
					return event.name != "phase" || game.phaseNumber == 0;
				},
				async content(event, trigger, player) {
					if (!_status.olzhuyan) {
						_status.olzhuyan = {};
					}
					if (event.triggername === "phaseBefore") {
						game.countPlayer(current => {
							_status.olzhuyan[current.playerid] = [current.hp, current.countCards("h")];
						});
					} else {
						_status.olzhuyan[trigger.player.playerid] = [trigger.player.hp, trigger.player.countCards("h")];
					}
				},
			},
		},
	},
	olleijie: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.skill), "令一名角色判定。若结果为♠2~9，其受到2点雷电伤害，否则其摸两张牌。")
				.set("ai", target => {
					const { player, sgn } = get.event();
					if (sgn > 0) {
						return get.damageEffect(target, target, player, "thunder");
					} else if (sgn == 0) {
						return get.attitude(player, target);
					}
					return 0;
				})
				.set(
					"sgn",
					(() => {
						let sgn = 0;
						game.countPlayer(current => {
							if (!current.hasSkillTag("rejudge")) {
								return;
							}
							sgn = get.sgnAttitude(player, current);
						});
						return sgn;
					})()
				)
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const { bool } = await target
				.judge(card => {
					const number = get.number(card);
					if (get.suit(card) == "spade" && number >= 2 && number <= 9) {
						return -4;
					}
					return 2;
				})
				.set("judge2", result => {
					return result.bool === false;
				})
				.forResult();
			if (bool) {
				await target.draw(2);
			} else {
				await target.damage(2, "thunder");
			}
		},
	},
	releijie: {
		audio: "olleijie",
		enable: "phaseUse",
		filterTarget: true,
		usable: 1,
		async content(event, trigger, player) {
			const target = event.target,
				result = await target
					.judge(card => {
						var number = get.number(card);
						if (get.suit(card) == "spade" && number >= 2 && number <= 9) {
							return -4;
						}
						return 2;
					})
					.set("judge2", result => {
						return result.bool === false ? true : false;
					})
					.forResult();
			if (result.bool) {
				await target.draw(2);
			} else {
				const card = new lib.element.VCard({ name: "sha", nature: "thunder", isCard: true });
				for (let i = 1; i <= 2; i++) {
					if (player.canUse(card, target, false)) {
						await player.useCard(card, target, false);
					} else {
						break;
					}
				}
			}
		},
		ai: {
			order: 10,
			result: {
				target(player, target) {
					let sgn = 0,
						eff = 0,
						num = get.attitude(player, target);
					const card = new lib.element.VCard({ name: "sha", nature: "thunder", isCard: true });
					game.countPlayer(current => {
						if (!current.hasSkillTag("rejudge")) {
							return;
						}
						sgn = get.sgnAttitude(player, current);
					});
					if (sgn > 0 && player.canUse(card, target, false)) {
						eff += get.effect(target, card, player, player) * 2;
						return eff * get.sgn(num);
					} else if (sgn == 0) {
						return num * get.sgn(num);
					}
					return 0;
				},
			},
		},
	},
	//张世平
	olhongji: {
		audio: 2,
		trigger: { global: "phaseZhunbeiBegin" },
		filter(event, player) {
			const list = player.getStorage("olhongji_used");
			if (event.player.isMinHandcard() && !list.includes("min")) {
				return true;
			}
			if (event.player.isMaxHandcard() && !list.includes("max")) {
				return true;
			}
			return false;
		},
		direct: true,
		async content(event, trigger, player) {
			let target = trigger.player;
			event.target = target;
			const list = player.getStorage("olhongji_used");
			let bool1 = target.isMinHandcard() && !list.includes("min"),
				str1 = "其手牌数为全场最少。你可以令其于本回合摸牌阶段结束后执行一个额外的摸牌阶段，然后本轮你不能再发动该分支。";
			let bool2 = target.isMaxHandcard() && !list.includes("max"),
				str2 = "其手牌数为全场最多。你可以令其于本回合出牌阶段结束后执行一个额外的出牌阶段，然后本轮你不能再发动该分支。";
			let next;
			if (bool1 && !bool2) {
				event.branch = 0;
				next = player
					.chooseBool(get.prompt("olhongji", target), str1)
					.set("ai", () => {
						return _status.event.bool;
					})
					.set("bool", get.attitude(player, trigger.player) > 1);
			} else if (!bool1 && bool2) {
				event.branch = 1;
				next = player
					.chooseBool(get.prompt("olhongji", target), str2)
					.set("ai", () => {
						return _status.event.bool;
					})
					.set("bool", get.attitude(player, trigger.player) > 1);
			} else if (bool1 && bool2) {
				next = player
					.chooseControl("摸牌阶段", "出牌阶段", "cancel2")
					.set("prompt", get.prompt("olhongji", target))
					.set("choiceList", [str1.slice(13), str2.slice(13)])
					.set("ai", () => _status.event.bool)
					.set("bool", () => (get.attitude(player, trigger.player) > 1 ? [0, 1].randomGet() : "cancel2"));
			}
			const result = await next.forResult();
			let choice = -1;
			if ((event.branch == 0 && result.bool) || result.control == "摸牌阶段") {
				choice = 0;
			}
			if ((event.branch == 1 && result.bool) || result.control == "出牌阶段") {
				choice = 1;
			}
			if (choice == 0) {
				player.logSkill("olhongji", target);
				target.addTempSkill("olhongji_draw");
			} else if (choice == 1) {
				player.logSkill("olhongji", target);
				target.addTempSkill("olhongji_use");
			}
			player.addTempSkill("olhongji_used", "roundStart");
			player.markAuto("olhongji_used", ["min", "max"][choice]);
		},
		ai: { expose: 0.25 },
		subSkill: {
			used: { charlotte: true, onremove: true },
			draw: {
				trigger: { player: "phaseDrawAfter" },
				charlotte: true,
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const evt = trigger.getParent("phase", true, true);
					if (evt?.phaseList) {
						evt.phaseList.splice(evt.num + 1, 0, "phaseDraw|olhongji");
					}
					player.removeSkill(event.name);
				},
			},
			use: {
				trigger: { player: "phaseUseAfter" },
				charlotte: true,
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const evt = trigger.getParent("phase", true, true);
					if (evt?.phaseList) {
						evt.phaseList.splice(evt.num + 1, 0, "phaseUse|olhongji");
					}
					player.removeSkill(event.name);
				},
			},
		},
	},
	olxinggu: {
		audio: 2,
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		locked: false,
		filter(event, player) {
			return event.name != "phase" || game.phaseNumber == 0;
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		group: "olxinggu_trade",
		async content(event, trigger, player) {
			const cards = [];
			for (let i = 0; i < 3; i++) {
				const card = get.cardPile2(function (card) {
					if (cards.includes(card)) {
						return false;
					}
					var type = get.subtype(card);
					return type == "equip3" || type == "equip4" || type == "equip6";
				});
				if (card) {
					cards.add(card);
				} else {
					break;
				}
			}
			if (cards.length) {
				const next = player.addToExpansion(cards, "draw");
				next.gaintag.add("olxinggu");
				await next;
			}
		},
		marktext: "贾",
		intro: {
			markcount: "expansion",
			mark(dialog, content, player) {
				var content = player.getExpansions("olxinggu");
				if (content && content.length) {
					if (player == game.me || player.isUnderControl()) {
						dialog.addAuto(content);
					} else {
						return "剩余" + get.cnNumber(content.length) + "匹马";
					}
				}
			},
		},
		subSkill: {
			trade: {
				audio: "olxinggu",
				trigger: { player: "phaseJieshuBegin" },
				filter(event, player) {
					return player.getExpansions("olxinggu").length;
				},
				direct: true,
				async content(event, trigger, player) {
					while (true) {
						const cards = player.getExpansions("olxinggu");
						if (_status.connectMode) {
							game.broadcastAll(function () {
								_status.noclearcountdown = true;
							});
						}
						const result = await player
							.chooseButton([get.prompt("olxinggu"), cards])
							.set("ai", button => {
								if (_status.event.toChoose == button.link) {
									return 1;
								}
								return 0;
							})
							.set(
								"toChoose",
								!event.aiCancel &&
									cards.find(card => {
										return game.hasPlayer(current => {
											if (!lib.skill.zhijian.filterTarget(card, player, current)) {
												return false;
											}
											return get.effect(current, card, player, player) > 0;
										});
									})
							)
							.forResult();
						if (result.bool) {
							const card = result.links[0];
							event.card = card;
							const result2 = await player
								.chooseTarget("将" + get.translation(card) + "置入一名其他角色的装备区", lib.skill.zhijian.filterTarget)
								.set("ai", target => {
									var player = _status.event.player;
									return get.effect(target, _status.event.card, player, player);
								})
								.set("card", card)
								.forResult();
							if (result2.bool) {
								const target = result2.targets[0];
								event.target = target;
								if (_status.connectMode) {
									game.broadcastAll(function () {
										delete _status.noclearcountdown;
										game.stopCountChoose();
									});
								}
								player.logSkill("olxinggu", target);
								player.$give(card, target, false);
								await target.equip(card);
								const card2 = get.cardPile2(cardx => {
									return get.suit(cardx) == "diamond";
								});
								if (card2) {
									await player.gain(card2, "gain2");
								} else {
									game.log("但是牌堆中并没有♦牌了！");
									player.chat("做了个亏本买卖…");
								}
								return;
							} else {
								if (!event.isMine() && !event.isOnline()) {
									event.aiCancel = true;
								}
							}
						} else {
							if (_status.connectMode) {
								game.broadcastAll(function () {
									delete _status.noclearcountdown;
									game.stopCountChoose();
								});
							}
							event.finish();
							return;
						}
					}
				},
			},
		},
	},
	//孙弘
	olxianbi: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return !player.getStorage("olzenrun").includes(target) && target.countCards("e") != player.countCards("h");
		},
		async content(event, trigger, player) {
			const del = event.target.countCards("e") - player.countCards("h");
			if (del == 0) {
				event.finish();
			} else if (del > 0) {
				await player.draw(Math.min(5, del));
			} else {
				const next = player.chooseToDiscard("险诐：弃置" + get.cnNumber(-del) + "张手牌", -del, "h", true, "allowChooseAll");
				player.addTempSkill("olxianbi_gain");
				await next;
			}
		},
		ai: {
			order: 5,
			result: {
				player(player, target) {
					return player.countCards("h", card => {
						return get.value(card) > 6;
					}) >= target.countCards("e")
						? 0
						: 1;
				},
			},
		},
		subSkill: {
			gain: {
				trigger: {
					player: "loseAfter",
				},
				filter(event, player) {
					return event.getParent(3).name == "olxianbi";
				},
				forced: true,
				charlotte: true,
				popup: false,
				async content(event, trigger, player) {
					const cards = [];
					const cards2 = trigger.cards;
					for (const cardx of cards2) {
						const type = get.type2(cardx, player);
						const card = get.discardPile(card => {
							return get.type2(card, false) === type && !cards2.includes(card) && !cards.includes(card);
						}, "random");
						if (card) {
							cards.push(card);
						}
					}
					if (cards.length) {
						player.gain({ cards, animate: "gain2" });
					}
				},
			},
		},
	},
	olzenrun: {
		audio: 2,
		trigger: { player: "drawBefore" },
		filter(event, player) {
			return (
				!player.hasSkill("olzenrun_used") &&
				game.hasPlayer(current => {
					return (
						!player.getStorage("olzenrun").includes(current) &&
						current != player &&
						current.hasCard(function (card) {
							return lib.filter.canBeGained(card, player, current);
						}, "he")
					);
				})
			);
		},
		direct: true,
		check(event, player) {
			return true;
		},
		async content(event, trigger, player) {
			let num = trigger.num;
			const result = await player
				.chooseTarget(get.prompt("olzenrun"), "改为获得一名其他角色" + get.cnNumber(num) + "张牌", (card, player, target) => {
					return (
						!player.getStorage("olzenrun").includes(target) &&
						target != player &&
						target.hasCard(function (card) {
							return lib.filter.canBeGained(card, player, target);
						}, "he")
					);
				})
				.set("ai", target => {
					return get.attitude(_status.event.player, target) / 5 + Math.random() + 2.5;
				})
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				event.target = target;
				player.logSkill("olzenrun", target);
				player.addTempSkill("olzenrun_used", ["phaseZhunbeiAfter", "phaseJudgeAfter", "phaseDrawAfter", "phaseUseAfter", "phaseDiscardAfter", "phaseJieshuAfter"]);
				trigger.cancel();
				const result2 = await player.gainPlayerCard(target, trigger.num, "he", true).forResult();
				if (result2.bool) {
					const cards = result2.cards;
					num = cards.length;
					event.num = num;
					const result3 = await target
						.chooseControl()
						.set("choiceList", ["摸" + get.cnNumber(num) + "张牌", "令其不能再对你发动〖险诐〗和〖谮润〗"])
						.set("prompt", get.translation(player) + "对你发动了【谮润】，请选择一项")
						.set("ai", () => {
							if (_status.event.bool) {
								return 0;
							}
							return 1;
						})
						.set("bool", get.attitude(target, player) > 0 || (num == 1 && Math.random() < 0.5) || num >= 2)
						.forResult();
					game.log(target, "选择了", "#y" + result3.control);
					if (result3.index == 0) {
						await target.draw(num);
					} else {
						player.markAuto("olzenrun", [target]);
					}
				} else {
					event.finish();
				}
			} else {
				event.finish();
			}
		},
		subSkill: {
			used: {
				charlotte: true,
			},
		},
	},
	//罗宪
	oldaili: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		filter(event, player) {
			return (
				player.countCards("h", card => {
					return card.hasGaintag("oldaili_tag");
				}) %
					2 ==
				0
			);
		},
		group: ["oldaili_record", "oldaili_show"],
		locked: false,
		check(event, player) {
			if (get.distance(event.player, player, "absolute") == 1 && !player.isTurnedOver()) {
				return false;
			}
			return true;
		},
		async content(event, trigger, player) {
			player.turnOver();
			player.draw({ num: 3, visible: true, gaintag: ["oldaili_tag"] });
		},
		mod: {
			aiValue(player, card, num) {
				if (num < 0 || get.itemtype(card) != "card" || !card.hasGaintag("oldaili_tag")) {
					return;
				}
				if (get.distance(_status.currentPhase, player, "absolute") == 1 && !player.isTurnedOver()) {
					return;
				}
				let dai = player.countCards("h", card => {
					return card.hasGaintag("oldaili_tag");
				});
				if (ui.selected.cards && ui.selected.cards.length) {
					dai += ui.selected.cards.filter(card => {
						return card.hasGaintag("oldaili_tag");
					}).length;
				}
				if (dai % 2) {
					return Math.sqrt(num);
				}
				return num + 6;
			},
			aiUseful() {
				return lib.skill.oldaili.mod.aiValue.apply(this, arguments);
			},
		},
		mark: true,
		marktext: "砺",
		intro: {
			markcount(storage, player) {
				return player.countCards("h", card => card.hasGaintag("oldaili_tag"));
			},
			mark(dialog, content, player) {
				var cards = player.getCards("h", card => card.hasGaintag("oldaili_tag"));
				if (cards.length) {
					dialog.addAuto(cards);
				} else {
					return "无展示牌";
				}
			},
		},
		subSkill: {
			record: {
				trigger: { global: "showCardsEnd" },
				forced: true,
				charlotte: true,
				popup: false,
				firstDo: true,
				filter(event, player) {
					return event.cards.some(i => get.owner(i) == player);
				},
				async content(event, trigger, player) {
					game.broadcastAll(
						cards => {
							cards.forEach(card => card.addGaintag("oldaili_tag"));
						},
						trigger.cards.filter(i => get.owner(i) === player)
					);
					player.markSkill("oldaili");
				},
			},
			show: {
				trigger: { player: "drawAfter" },
				filter(event, player) {
					return event.result?.length && event.getParent().name == "oldaili";
				},
				forced: true,
				charlotte: true,
				popup: false,
				firstDo: true,
				async content(event, trigger, player) {
					player.showCards(trigger.result);
				},
			},
		},
	},
	//胡班
	
	//王瓘
	olmiuyan: {
		audio: 2,
		enable: "chooseToUse",
		viewAsFilter(player) {
			return player.hasCard(card => get.color(card) == "black", "hes");
		},
		viewAs: { name: "huogong" },
		filterCard: { color: "black" },
		position: "hes",
		check(card) {
			var player = _status.event.player,
				suits = lib.suit.slice(0);
			if (
				player.countCards("h") > 4 &&
				player.hasCard(function (card) {
					suits.remove(get.suit(card));
					return suits.length == 0;
				}, "h")
			) {
				return 8 - get.value(card);
			}
			return 4 - get.value(card);
		},
		promptfunc() {
			if (_status.event.player.storage.olmiuyan) {
				return "转换技。你可以将一张黑色牌当做【火攻】使用。若此牌未造成伤害，则你令此技能失效直到本轮结束。";
			}
			return "转换技。你可以将一张黑色牌当做【火攻】使用。若此牌造成了伤害，则你获得此阶段内所有被展示过的牌。";
		},
		async precontent(event, trigger, player) {
			player.changeZhuanhuanji("olmiuyan");
			var card = event.result.card;
			if (!card.storage) {
				card.storage = {};
			}
			if (player.storage.olmiuyan) {
				card.storage.olmiuyan_gain = true;
				player.addTempSkill("olmiuyan_gain");
			} else {
				card.storage.olmiuyan_remove = true;
				player.addTempSkill("olmiuyan_remove");
			}
		},
		init(player) {
			player.addSkill("olmiuyan_counter");
		},
		onremove(player) {
			player.removeSkill("olmiuyan_counter");
		},
		zhuanhuanji: true,
		mark: true,
		marktext: "☯",
		ai: {
			order(item, player) {
				if (player.storage.olmiuyan) {
					return 1;
				}
				return 8;
			},
		},
		intro: {
			content(storage) {
				if (storage) {
					return "转换技。你可以将一张黑色牌当做【火攻】使用。然后若此牌未造成伤害，则你令此技能失效直到本轮结束。";
				}
				return "转换技。你可以将一张黑色牌当做【火攻】使用。然后若此牌造成了伤害，则你获得此阶段内所有被展示过的牌。";
			},
		},
		subSkill: {
			counter: {
				trigger: {
					global: ["showCardsEnd", "phaseZhunbeiBefore", "phaseJudgeBefore", "phaseDrawBefore", "phaseUseBefore", "phaseDiscardBefore", "phaseJieshuBefore"],
				},
				forced: true,
				charlotte: true,
				popup: false,
				firstDo: true,
				filter(event, player) {
					if (event.name == "showCards") {
						return get.itemtype(event.cards) == "cards";
					}
					return true;
				},
				async content(event, trigger, player) {
					if (trigger.name === "showCards") {
						game.broadcastAll(cards => {
							cards.forEach(card => card.addGaintag("olmiuyan_tag"));
						}, trigger.cards);
					} else {
						game.players.forEach(current => current.removeGaintag("olmiuyan_tag"));
					}
				},
			},
			gain: {
				audio: "olmiuyan",
				trigger: { player: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					return (
						event.card.storage &&
						event.card.storage.olmiuyan_gain &&
						player.hasHistory("sourceDamage", function (evt) {
							return evt.card == event.card;
						}) &&
						game.hasPlayer(function (current) {
							return current != player && current.hasCard(card => card.hasGaintag("olmiuyan_tag"));
						})
					);
				},
				logTarget(event, player) {
					return game.filterPlayer(function (current) {
						return current != player && current.hasCard(card => card.hasGaintag("olmiuyan_tag"));
					});
				},
				async content(event, trigger, player) {
					const cards = [];
					const players = game.filterPlayer(current => current !== player).sortBySeat();
					players.forEach(current => {
						const cardsx = current.getCards("h", card => {
							return card.hasGaintag("olmiuyan_tag");
						});
						if (cardsx.length) {
							cards.addArray(cardsx);
						}
					});
					player.gain({ cards, animate: "give" });
				},
			},
			remove: {
				audio: "olmiuyan",
				trigger: { player: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					return (
						event.card.storage &&
						event.card.storage.olmiuyan_remove &&
						!player.hasHistory("sourceDamage", function (evt) {
							return evt.card == event.card;
						})
					);
				},
				async content(event, trigger, player) {
					player.tempBanSkill("olmiuyan", "roundStart");
				},
			},
		},
	},
	olshilu: {
		audio: 2,
		trigger: { player: "damageEnd" },
		forced: true,
		filter(event, player) {
			return player.hp > 0;
		},
		async content(event, trigger, player) {
			await player.draw(Math.min(5, player.hp));
			const targets = game.filterPlayer(current => current != player && current.countCards("h") > 0 && player.inRange(current));
			if (targets.length > 0) {
				let result;
				if (targets.length == 1) {
					event._result = { bool: true, targets: targets };
					result = event._result;
				} else {
					result = await player
						.chooseTarget(true, "请选择一名攻击范围内的角色", "然后你选择该角色的一张手牌，令此牌视为【杀】", function (card, player, target) {
							return target != player && target.countCards("h") > 0 && player.inRange(target);
						})
						.set("ai", function (target) {
							return -get.attitude(_status.event.player, target);
						})
						.forResult();
				}
				if (result.bool) {
					const target = result.targets[0];
					event.target = target;
					player.line(target, "green");
					const result2 = await player.choosePlayerCard(target, true, "h").forResult();
					if (result2.bool) {
						target.addSkill("olshilu_viewas");
						target.showCards(result2.cards);
						target.addGaintag(result2.cards, "olshilu");
					}
				}
			} else {
				event.finish();
			}
		},
		ai: {
			maixie: true,
		},
		subSkill: {
			viewas: {
				mod: {
					cardname(card) {
						if (get.itemtype(card) == "card" && card.hasGaintag("olshilu")) {
							return "sha";
						}
					},
					cardnature(card) {
						if (get.itemtype(card) == "card" && card.hasGaintag("olshilu")) {
							return false;
						}
					},
				},
				charlotte: true,
			},
		},
	},
	//张翼
	
	
	//朱儁
	
	//马休马铁
	rekenshang: {
		audio: "olkenshang",
		enable: "chooseToUse",
		filterCard: true,
		selectCard: [2, Infinity],
		viewAsFilter(player) {
			return player.countCards("hes") > 1;
		},
		check(card) {
			var player = _status.event.player;
			if (
				game.countPlayer(function (current) {
					return current != player && player.canUse("sha", current) && get.effect(current, { name: "sha" }, player, player) > 0;
				}) <= ui.selected.cards.length
			) {
				return 0;
			}
			if (_status.event.player.countCards("hes") >= 3) {
				return 8 - ui.selected.cards.length - get.value(card);
			}
			return 6 - ui.selected.cards.length - get.value(card);
		},
		position: "hes",
		viewAs: {
			name: "sha",
			storage: { olkenshang: true },
		},
		onuse(links, player) {
			player.addTempSkill("rekenshang_effect");
		},
		allowChooseAll: true,
		ai: {
			order(item, player) {
				if (player.countCards("hes") >= 3) {
					return 6;
				}
				return 4;
			},
			result: {
				target(player, target, card, isLink) {
					let eff = -1.5,
						odds = 1.35,
						num = 1;
					if (isLink) {
						let cache = _status.event.getTempCache("sha_result", "eff");
						if (typeof cache !== "object" || cache.card !== get.translation(card)) {
							return eff;
						}
						if (cache.odds < 1.35 && cache.bool) {
							return 1.35 * cache.eff;
						}
						return cache.odds * cache.eff;
					}
					if (
						player.hasSkill("jiu") ||
						player.hasSkillTag("damageBonus", true, {
							target: target,
							card: card,
						})
					) {
						if (
							target.hasSkillTag("filterDamage", null, {
								player: player,
								card: card,
								jiu: true,
							})
						) {
							eff = -0.5;
						} else {
							num = 2;
							if (get.attitude(player, target) > 0) {
								eff = -7;
							} else {
								eff = -4;
							}
						}
					}
					if (
						!player.hasSkillTag(
							"directHit_ai",
							true,
							{
								target: target,
								card: card,
							},
							true
						)
					) {
						odds -= 0.7 * target.mayHaveShan(player, "use", true, "odds");
					}
					_status.event.putTempCache("sha_result", "eff", {
						bool: target.hp > num && get.attitude(player, target) > 0,
						card: get.translation(card),
						eff: eff,
						odds: odds,
					});
					return odds * eff;
				},
			},
			respondSha: true,
			skillTagFilter: player => player.countCards("hes") > 1,
		},
		subSkill: {
			effect: {
				audio: "olkenshang",
				trigger: { player: "useCard2" },
				charlotte: true,
				group: "rekenshang_after",
				direct: true,
				filter(event, player) {
					return (
						event.card.storage &&
						event.card.storage.olkenshang &&
						game.countPlayer(function (current) {
							return current != player && lib.filter.targetEnabled2(event.card, player, current) && lib.filter.targetInRange(event.card, player, current);
						}) >= event.cards.length
					);
				},
				async content(event, trigger, player) {
					const result = await player
						.chooseTarget(trigger.cards.length, "是否更改" + get.translation(trigger.card) + "的目标？", "选择" + get.cnNumber(trigger.cards.length) + "名角色作为" + get.translation(trigger.card) + "的目标，覆盖原先存在的目标", function (card, player, target) {
							var evt = _status.event.getTrigger();
							return target != player && lib.filter.targetEnabled2(evt.card, player, target) && lib.filter.targetInRange(evt.card, player, target);
						})
						.set("ai", function (target) {
							var evt = _status.event.getTrigger();
							return get.effect(target, evt.card, evt.player, evt.player);
						})
						.forResult();
					if (result.bool) {
						if (player != event.player && !player.isOnline()) {
							await game.delayx();
						}
					} else {
						event.finish();
						return;
					}
					const targets = result.targets;
					player.logSkill("rekenshang_effect", targets);
					trigger.targets.length = 0;
					trigger.targets.addArray(targets);
					game.log(targets, "成为了", trigger.card, "的新目标");
				},
			},
			after: {
				audio: "olkenshang",
				trigger: { player: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					if (event.card.name != "sha" || !event.card.storage || !event.card.storage.olkenshang) {
						return false;
					}
					var num = 0;
					game.countPlayer2(current => {
						current.getHistory("damage", evt => {
							if (evt.card == event.card) {
								num += evt.num;
							}
						});
					});
					return num < event.cards.length;
				},
				async content(event, trigger, player) {
					player.draw();
				},
			},
		},
	},
	olkenshang: {
		audio: 2,
		enable: "phaseUse",
		filterCard: true,
		selectCard: [1, Infinity],
		check(card) {
			return 5.5 - get.value(card);
		},
		position: "hes",
		viewAs: {
			name: "sha",
			storage: { olkenshang: true },
		},
		onuse(links, player) {
			player.addTempSkill("olkenshang_effect");
		},
		allowChooseAll: true,
		ai: {
			order: 1,
			threaten: 1.1,
			effect: {
				player_use(card, player, target) {
					if (_status._olkenshang_aiChecking || ui.selected.targets.length) {
						return;
					}
					if (typeof card != "object" || !card.storage || !card.storage.olkenshang) {
						return false;
					}
					_status._olkenshang_aiChecking = true;
					var eff = 0;
					var targets = game.filterPlayer(current => current != player && player.canUse(card, current, false) && !player.inRange(current));
					for (var target of targets) {
						eff += get.effect(target, card, player, player);
					}
					delete _status._olkenshang_aiChecking;
					if (eff > 0) {
						return [0, eff / Math.max(0.01, get.attitude(player, player))];
					}
				},
			},
		},
		subSkill: {
			effect: {
				audio: "olkenshang",
				trigger: { player: "useCard2" },
				charlotte: true,
				logTarget(event, player) {
					return game.filterPlayer(current => current != player && player.canUse(event.card, current, false) && !player.inRange(current));
				},
				prompt2: "将此牌目标改为攻击范围外的所有其他角色",
				group: "olkenshang_after",
				check(event, player) {
					var eff1 = 0,
						eff2 = 0;
					for (var target of event.targets) {
						eff1 += get.effect(target, event.card, event.player, player);
					}
					var targets = game.filterPlayer(current => current != player && player.canUse(event.card, current, false) && !player.inRange(current));
					for (var target of targets) {
						eff2 += get.effect(target, event.card, event.player, player);
					}
					return eff2 > eff1;
				},
				filter(event, player) {
					return event.card.name == "sha" && event.card.storage && event.card.storage.olkenshang && event.targets.length && game.filterPlayer(current => current != player && player.canUse(event.card, current, false) && !player.inRange(current)).length;
				},
				async content(event, trigger, player) {
					trigger.targets.removeArray(trigger.targets);
					const targets = game.filterPlayer(current => current != player && player.canUse(trigger.card, current, false) && !player.inRange(current));
					if (targets.length) {
						trigger.targets.addArray(targets);
					}
				},
			},
			after: {
				audio: "olkenshang",
				trigger: { player: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					if (event.card.name != "sha" || !event.card.storage || !event.card.storage.olkenshang) {
						return false;
					}
					var num = 0;
					game.countPlayer2(current => {
						current.getHistory("damage", evt => {
							if (evt.card == event.card) {
								num += evt.num;
							}
						});
					});
					return num > 0;
				},
				async content(event, trigger, player) {
					let num = 0;
					const len = trigger.cards.length;
					game.countPlayer2(current => {
						current.getHistory("damage", evt => {
							if (evt.card == trigger.card) {
								num += evt.num;
							}
						});
					});
					if (len > num) {
						await player.draw(num);
						event.finish();
						return;
					}
					const skills = player.getSkills(null, false, false).filter(skill => {
						var info = get.info(skill);
						if (!info || info.charlotte || get.skillInfoTranslation(skill, player).length == 0) {
							return false;
						}
						return true;
					});
					let result;
					if (skills.length == 1) {
						event._result = { control: skills[0] };
						result = event._result;
					} else {
						result = await player
							.chooseControl(skills)
							.set(
								"choiceList",
								skills.map(i => {
									return '<div class="skill">【' + get.translation(lib.translate[i + "_ab"] || get.translation(i).slice(0, 2)) + "】</div><div>" + get.skillInfoTranslation(i, player, false) + "</div>";
								})
							)
							.set("displayIndex", false)
							.set("prompt", "垦伤：选择失去一个技能")
							.set("ai", () => {
								var choices = _status.event.controls.slice();
								var negs = choices.filter(i => {
									var info = get.info(i);
									if (!info || !info.ai) {
										return false;
									}
									return info.ai.neg || info.ai.halfneg;
								});
								if (negs.length) {
									return negs.randomGet();
								}
								if (choices.includes("mashu")) {
									return "mashu";
								}
								return choices.randomGet();
							})
							.forResult();
					}
					player.removeSkills(result.control);
				},
			},
		},
	},
	//董荼那
	oljianman: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		forced: true,
		direct: true,
		filter(event, player) {
			var history = game.getGlobalHistory("useCard", evt => {
				return get.type(evt.card) == "basic";
			});
			if (history.length < 2) {
				return false;
			}
			var users = history.slice(0, 2).map(i => i.player);
			var list = users.filter(user => user == player);
			if (list.length == 1) {
				var target = users.filter(user => user != player)[0];
				return target && target.isIn() && target.countDiscardableCards(player, "he");
			}
			if (list.length == 2) {
				return history.slice(0, 2).some(evt => {
					var card = evt.card;
					return player.hasUseTarget({
						name: card.name,
						nature: card.nature,
						isCard: true,
					});
				});
			}
			return false;
		},
		async content(event, trigger, player) {
			const history = game.getGlobalHistory("useCard", evt => {
				return get.type(evt.card) == "basic";
			});
			const list = history
				.slice(0, 2)
				.map(i => i.player)
				.filter(user => user == player);
			if (list.length == 1) {
				const users = history.slice(0, 2).map(i => i.player);
				const target = users.filter(user => user != player)[0];
				player.logSkill("oljianman", target);
				await player.discardPlayerCard(target, "he", true);
				event.finish();
				return;
			} else if (list.length == 2) {
				const evts = history.slice(0, 2);
				const vcard = [];
				for (const evt of evts) {
					const card = evt.card;
					if (vcard.length && vcard[0][2] == card.name && vcard[0][3] == card.nature) {
						continue;
					}
					if (player.hasUseTarget({ name: card.name, nature: card.nature, isCard: true })) {
						vcard.push(["基本", "", card.name, card.nature]);
					}
				}
				let result;
				if (vcard.length == 1) {
					event._result = { bool: true, links: [vcard[0]] };
					result = event._result;
				} else {
					result = await player
						.chooseButton(["鹣蛮：视为使用其中一张牌", [vcard, "vcard"]])
						.set("ai", function (button) {
							return _status.event.player.getUseValue({
								name: button.link[2],
								nature: button.link[3],
							});
						})
						.forResult();
				}
				if (result.bool) {
					const card = { name: result.links[0][2], nature: result.links[0][3], isCard: true };
					await player
						.chooseUseTarget(card, true)
						.set("logSkill", "oljianman")
						.set("prompt", "鹣蛮：选择" + get.translation(card) + "的目标");
				}
			} else {
				event.finish();
			}
		},
	},
	//张华
	olbihun: {
		audio: 2,
		trigger: { player: "useCardToPlayer" },
		forced: true,
		filter(event, player) {
			return event.isFirstTarget && player.countCards("h") > player.getHandcardLimit() && event.targets.some(target => target != player);
		},
		//group:'olbihun_give',
		async content(event, trigger, player) {
			if (trigger.targets.length === 1) {
				const cards = trigger.cards.filterInD();
				if (cards.length) {
					game.delayx();
					trigger.targets[0].gain({ cards, animate: "gain2" });
				}
			}
			const targets = trigger.targets.filter(target => target !== player);
			trigger.targets.removeArray(targets);
			trigger.getParent().triggeredTargets1.removeArray(targets);
		},
		ai: {
			threaten: 0.8,
			neg: true,
			effect: {
				player(card, player, target) {
					if ((!card.isCard || !card.cards) && get.itemtype(card) != "card") {
						return;
					}
					let cs = 0;
					if (
						target &&
						player != target &&
						player.countCards("h", i => {
							if (card === i || (card.cards && card.cards.includes(i))) {
								cs++;
								return false;
							}
							return true;
						}) > player.getHandcardLimit()
					) {
						let targets = [],
							evt = _status.event.getParent("useCard");
						targets.addArray(ui.selected.targets);
						if (evt && evt.card == card) {
							targets.addArray(evt.targets);
						}
						if (targets.length) {
							if (targets.length > 1 || !targets.includes(target)) {
								return "zeroplayertarget";
							}
							return;
						}
						let info = get.info(card);
						if (!info || info.notarget || !info.filterTarget) {
							return;
						}
						let range,
							select = get.copy(info.selectTarget),
							filter;
						if (select === undefined) {
							range = [1, 1];
						} else if (typeof select === "number") {
							range = [select, select];
						} else if (get.itemtype(select) === "select") {
							range = select;
						} else if (typeof select === "function") {
							range = select(card, player);
							if (typeof range == "number") {
								range = [range, range];
							}
						}
						if (info.singleCard) {
							range = [1, 1];
						}
						game.checkMod(card, player, range, "selectTarget", player);
						if (range[1] < -1) {
							range = [1, 1];
						} else if (range[0] < 0) {
							if (info.filterTarget === true) {
								filter = game.players.length;
							} else {
								filter = game.countPlayer(current => {
									return info.filterTarget(card, player, current);
								});
							}
							range = [filter, filter];
						}
						if (range && range[0] > 1 && range[1] > 1) {
							return "zeroplayertarget";
						}
						return [0, 0, 0, 1];
					}
				},
			},
		},
		/*subSkill:{
			give:{
				trigger:{player:'useCardAfter'},
				filter:function(event,player){
					return event._olbihun&&event._olbihun.isIn()&&event.cards.filterInD().length;
				},
				forced:true,
				popup:false,
				content:function(){
					trigger._olbihun.gain(trigger.cards.filterInD(),'gain2');
				}
			}
		}*/
	},
	olchuanwu: {
		audio: 2,
		trigger: {
			player: "damageEnd",
			source: "damageSource",
		},
		forced: true,
		filter(event, player) {
			return player.getAttackRange() > 0;
		},
		async content(event, trigger, player) {
			let skills = game.filterSkills(
				player.getStockSkills(true, true).filter(skill => {
					const info = get.info(skill);
					return !info.persevereSkill || !info.charlotte;
				}),
				player
			);
			const num = Math.min(player.getAttackRange(), skills.length);
			skills = skills.slice(0, num);
			player.disableSkill("olchuanwu", skills);
			player.addTempSkill("olchuanwu_restore");
			let str = "";
			for (const i of skills) {
				str += `【${get.translation(i)}】、`;
				player.popup(i);
			}
			str = str.slice(0, -1);
			game.log(player, "的技能", `#g${str}`, "失效了");
			player.draw(num);
		},
		subSkill: {
			restore: {
				charlotte: true,
				forced: true,
				popup: false,
				onremove(player) {
					player.enableSkill("olchuanwu");
					game.log(player, "恢复了技能");
				},
			},
		},
	},
	oljianhe: {
		audio: 2,
		enable: "phaseUse",
		filterTarget(card, player, target) {
			return !player.getStorage("oljianhe_used").includes(target);
		},
		filterCard(card, player) {
			if (ui.selected.cards.length) {
				var cardx = ui.selected.cards[0];
				if (get.type(cardx) == "equip") {
					return get.type(card) == "equip";
				}
				return get.name(card) == get.name(cardx);
			}
			var cards = player.getCards("he");
			for (var cardx of cards) {
				if (card != cardx) {
					if (get.type(cardx) == "equip" && get.type(card) == "equip") {
						return true;
					}
					if (get.name(card) == get.name(cardx)) {
						return true;
					}
				}
			}
			return false;
		},
		selectCard: [2, Infinity],
		position: "he",
		complexCard: true,
		discard: false,
		lose: false,
		delay: 0.5,
		check(card) {
			if (get.type(card) == "equip") {
				return 10 - get.value(card);
			}
			return 7 - get.value(card);
		},
		async content(event, trigger, player) {
			const { cards, target } = event;
			event.type = get.type2(cards[0], player);
			const next = player.recast(cards);
			player.addTempSkill("oljianhe_used", "phaseUseAfter");
			player.markAuto("oljianhe_used", [target]);
			await next;
			const type = event.type;
			const result = await target
				.chooseCard(get.translation(player) + "对你发动了【剑合】", "请重铸" + get.cnNumber(cards.length) + "张" + get.translation(type) + "牌，或点“取消”受到1点雷电伤害", cards.length, "he", (card, player) => {
					return get.type2(card) == _status.event.type && player.canRecast(card);
				})
				.set("ai", card => {
					if (_status.event.goon) {
						return (get.type(card) == "equip" ? 15 : 7) - get.value(card);
					}
					return 0;
				})
				.set("type", type)
				.set("goon", get.damageEffect(target, player, target, "thunder") < 0)
				.forResult();
			if (result.bool) {
				await target.recast(result.cards);
			} else {
				await target.damage(player, "thunder");
			}
			await game.delayx();
		},
		ai: {
			order(item, player) {
				if (player.hasSkill("olbihun") && player.countCards("h") > player.getHandcardLimit()) {
					return 11;
				}
				return 4;
			},
			threaten: 2.4,
			expose: 0.1,
			result: {
				player: 1,
				target(player, target) {
					const cards = ui.selected.cards,
						type = get.type2(cards[0]),
						damage = get.damageEffect(target, player, target, "thunder");
					if (player === target) {
						if (
							target.countCards("he", card => {
								return !cards.includes(card) && get.type(card) === type && get.value(card) < 6;
							}) >= cards.length
						) {
							return Math.max(2, damage);
						}
						return damage;
					}
					const he = target.getCards("he"),
						known = target.getKnownCards(player);
					let num = 0;
					if (type === "basic") {
						num = 0.42;
					} else if (type === "equip") {
						num = 0.1;
					} else if (type === "trick") {
						num = 0.25;
					}
					if (
						known.filter(card => {
							return get.type(card) === type && get.value(card) < 6;
						}).length +
							(he - known.length) * num >=
						cards.length
					) {
						return Math.max(3, damage);
					}
					return damage;
				},
			},
		},
		subSkill: {
			used: {
				charlotte: true,
				onremove: true,
				intro: { content: "本阶段已对$发动过技能" },
			},
		},
	},
	//屈晃
	olqiejian: {
		audio: 2,
		trigger: { global: ["loseAfter", "equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"] },
		getIndex(event, player) {
			return game
				.filterPlayer(current => {
					if (current.countCards("h")) {
						return false;
					}
					const evt = event.getl(current);
					return evt?.hs?.length && !player.getStorage("olqiejian_ban").includes(current);
				})
				.sortBySeat(_status.currentPhase);
		},
		filter: (event, player, name, target) => target?.isIn(),
		logTarget: (event, player, name, target) => target,
		check: (event, player, name, target) =>
			get.attitude(player, target) > 0 ||
			target.hasCards("ej", i => {
				if (get.position(i) == "e") {
					return get.equipResult(player, target, i) * get.sgnAttitude(player, target) < 0;
				}
				return (
					get.effect(
						target,
						{
							name: i.viewAs || i.name,
							cards: [i],
						},
						target,
						player
					) < 0
				);
			}),
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await player.draw("nodelay");
			await target.draw();
			const targets = [player, target].filter(i => i.countDiscardableCards(player, "ej"));
			const result = !targets.length
				? { bool: false, targets: [] }
				: await player
						.chooseTarget("切谏：选择一名角色", `弃置你或${get.translation(target)}场上的一张牌；或点击“取消”令你于本轮不能再对其发动此技能`, (card, player, target) => {
							return get.event().targets.includes(target);
						})
						.set("ai", target => {
							const player = get.player();
							const sign = get.sgnAttitude(player, target);
							const num = target
								.getCards("ej")
								.map(i => {
									if (get.position(i) == "e") {
										return get.equipResult(player, target, i) * sign;
									}
									return get.effect(
										target,
										{
											name: i.viewAs || i.name,
											cards: [i],
										},
										target,
										player
									);
								})
								.sort((a, b) => a - b)[0];
							if (typeof num !== "number" || num >= 0) {
								return 0;
							}
							return 6 - num;
						})
						.set("targets", targets)
						.forResult();
			if (result.bool) {
				const targetx = result.targets[0];
				if (targetx.countDiscardableCards(player, "ej")) {
					await player.discardPlayerCard(targetx, "ej", true);
				}
			} else {
				player.addTempSkill(event.name + "_ban", "roundStart");
				player.markAuto(event.name + "_ban", [target]);
			}
		},
		subSkill: {
			ban: {
				onremove: true,
				charlotte: true,
				intro: { content: "本轮不能再对$发动〖切谏〗" },
			},
		},
	},
	olnishou: {
		audio: 2,
		trigger: {
			player: "loseAfter",
			global: ["loseAsyncAfter", "equipAfter"],
		},
		forced: true,
		filter(event, player) {
			var phaseName;
			for (var name of lib.phaseName) {
				var evt = event.getParent(name);
				if (!evt || evt.name != name) {
					continue;
				}
				phaseName = name;
			}
			var cards = event.getd(player, "es");
			return (
				cards.length &&
				(cards.some(card => {
					if (get.position(card, true) != "d") {
						return false;
					}
					return player.hasUseTarget(get.autoViewAs({ name: "shandian" }, [card]));
				}) ||
					(phaseName && !player.hasSkill("olnishou_swap")))
			);
		},
		direct: true,
		async content(event, trigger, player) {
			let cards = trigger.getd(player, "es");
			const choices = [];
			const choiceList = ["将" + (cards.length ? get.translation(cards[0]) : "这些牌中第一张能当【闪电】对你使用的牌") + "当【闪电】使用", "本阶段结束时，你与一名手牌数最少的角色交换手牌"];
			cards = cards.filter(card => {
				if (get.position(card, true) != "d") {
					return false;
				}
				return player.hasUseTarget(get.autoViewAs({ name: "shandian" }, [card]));
			});
			event.cards = cards;
			let phaseName;
			for (const name of lib.phaseName) {
				const evt = trigger.getParent(name);
				if (!evt || evt.name != name) {
					continue;
				}
				phaseName = name;
			}
			if (cards.length) {
				choices.push("选项一");
			} else {
				choiceList[0] = '<span style="opacity:0.5">' + choiceList[0] + "</span>";
			}
			if (phaseName && !player.hasSkill("olnishou_swap")) {
				choices.push("选项二");
			} else {
				choiceList[1] = '<span style="opacity:0.5">' + choiceList[1] + "</span>";
			}
			event.phaseName = phaseName;
			if (!choices.length) {
				event.finish();
				return;
			}
			const result = await player
				.chooseControl(choices)
				.set("choiceList", choiceList)
				.set("prompt", "泥首：选择一项")
				.set("ai", (event, player) => {
					if (get.event().controls.length == 1) {
						return 0;
					} else if (
						game.hasPlayer(current => {
							return current != player && current.isMinHandcard() && get.attitude(player, current) > 0;
						})
					) {
						return 1;
					}
					return 0;
				})
				.forResult();
			player.logSkill("olnishou");
			game.log(player, "选择了", "#y" + result.control);
			if (result.control == "选项一") {
				const card = cards[0];
				await player.chooseUseTarget({ name: "shandian" }, [card], true);
			} else {
				const name = event.phaseName;
				player.storage.olnishou_swap = name;
				player.addTempSkill("olnishou_swap", name + "After");
			}
		},
		ai: {
			neg: true,
		},
		subSkill: {
			swap: {
				audio: "olnishou",
				charlotte: true,
				forced: true,
				direct: true,
				onremove: true,
				trigger: {
					global: ["phaseZhunbeiEnd", "phaseJudgeEnd", "phaseDrawEnd", "phaseUseEnd", "phaseDiscardEnd", "phaseJieshuEnd"],
				},
				async content(event, trigger, player) {
					if (trigger.name != player.storage.olnishou_swap || !event.player.isIn()) {
						player.removeSkill("olnishou_swap");
						event.finish();
						return;
					}
					const result = await player
						.chooseTarget("泥首：与一名手牌数最少的角色交换手牌", true, (card, player, target) => {
							return target.isMinHandcard();
						})
						.forResult();
					if (result.bool) {
						const target = result.targets[0];
						player.logSkill("olnishou_swap", target);
						if (target != player) {
							await player.swapHandcards(target);
						}
					}
					player.removeSkill("olnishou_swap");
				},
			},
		},
	},
	//马承
	olchenglie: {
		audio: 2,
		trigger: { player: "useCard2" },
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			return game.hasPlayer(function (current) {
				return !event.targets.includes(current) && player.canUse(event.card, current);
			});
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.skill), "为" + get.translation(trigger.card) + "多指定至多两个目标，并发动后续效果", [1, 2], (card, player, target) => {
					var evt = _status.event.getTrigger();
					return !evt.targets.includes(target) && player.canUse(evt.card, target);
				})
				.set("ai", function (target) {
					var player = _status.event.player,
						evt = _status.event.getTrigger();
					return get.effect(target, evt.card, player, player);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			let { targets } = event;
			trigger.targets.addArray(targets);
			targets = trigger.targets;
			let cards = get.cards(targets.length, true);
			await player.showCards(cards, get.translation(player) + "发动了【骋烈】", true).set("clearArena", false);
			const hs = player.getCards("h");
			const next = player.chooseToMove("骋烈：是否交换一张牌？");
			next.set("list", [
				["〖骋烈〗展示", cards, "olchenglie"],
				["你的手牌", hs],
			]);
			next.set("filterMove", function (from, to, moved) {
				if (typeof to == "number") {
					return false;
				}
				var player = _status.event.player;
				var hs = player.getCards("h");
				var changed = hs.filter(function (card) {
					return !moved[1].includes(card);
				});
				var changed2 = moved[1].filter(function (card) {
					return !hs.includes(card);
				});
				if (changed.length < 1) {
					return true;
				}
				var pos1 = moved[0].includes(from.link) ? 0 : 1,
					pos2 = moved[0].includes(to.link) ? 0 : 1;
				if (pos1 == pos2) {
					return true;
				}
				if (pos1 == 0) {
					if (changed.includes(from.link)) {
						return true;
					}
					return changed2.includes(to.link);
				}
				if (changed2.includes(from.link)) {
					return true;
				}
				return changed.includes(to.link);
			});
			next.set("processAI", function (list) {
				var cards1 = list[0][1].slice(),
					cards2 = list[1][1].slice();
				var card1 = cards1.sort((a, b) => get.value(b) - get.value(a))[0];
				var card2 = cards2.sort((a, b) => get.value(a) - get.value(b))[0];
				if (card1 && card2 && get.value(card1) > get.value(card2)) {
					cards1.remove(card1);
					cards2.remove(card2);
					cards1.push(card2);
					cards2.push(card1);
				}
				return [cards1, cards2];
			});
			const result = await next.forResult();
			if (result.moved?.length) {
				const { moved } = result;
				let card1, card2;
				for (const i of moved[0]) {
					if (!cards.includes(i)) {
						card1 = i;
					}
				}
				for (const i of moved[1]) {
					if (!hs.includes(i)) {
						card2 = i;
					}
				}
				if (card1 && card2) {
					player.$throw(1, 1000);
					cards.forEach((i, ind, arr) => {
						if (i == card2) {
							arr[ind] = card1;
						}
					});
					/*await player
						.lose(card1, ui.cardPile)
						.set("insert_index", event => event.cardx)
						.set("cardx", card2);*/
					await player.lose(card1, ui.ordering);
					await player.gain(card2, "draw");
					game.log(player, "交换了一张牌");
				}
				game.broadcastAll(ui.clear);
				//await game.cardsGotoOrdering(cards);
				const given = [];
				const cardsx = cards.slice();
				while (targets.some(i => !given.includes(i) && i.isIn()) && cardsx.length) {
					const result = await player
						.chooseButtonTarget({
							createDialog: ["骋烈：将这些牌置于目标角色的武将牌上", cardsx],
							forced: true,
							filterButton: true,
							filterTarget(card, player, target) {
								return !get.event().given.includes(target) && get.event().targets.includes(target);
							},
							given: given,
							targets: targets,
							ai2(target) {
								const color = get.color(ui.selected.buttons[0].link),
									player = _status.event.player;
								const evt = _status.event.getTrigger();
								if (color == "red") {
									const eff = get.effect(target, evt.card, player, target),
										att = get.attitude(player, target);
									if (eff >= 0 && att < 0) {
										return -1;
									}
									if (eff < 0 && att < 0 && target.hasCard(card => ["shan", "caochuan"].includes(get.name(card)), "hs")) {
										return 10;
									}
								}
								return 1;
							},
						})
						.forResult();
					if (result.targets?.length && result.links?.length) {
						const {
							targets: [target],
							links: [card],
						} = result;
						player.line(target);
						given.push(target);
						const next = target.addToExpansion(card);
						next.gaintag.add(event.name);
						player.addTempSkill("olchenglie_effect", "phaseUseAfter");
						trigger.card.storage ??= {};
						trigger.card.storage.olchenglie = player;
						target.storage.olchenglie_viewer = player;
						cardsx.remove(card);
						const cardx = player == game.me || player.isUnderControl() ? card : 1;
						player.$give(cardx, target, false);
						await next;
					}
					await game.delayx();
				}
			}
		},
		marktext: "骋",
		intro: {
			markcount: "expansion",
			mark(dialog, content, player) {
				var content = player.getExpansions("olchenglie");
				if (content && content.length) {
					if (game.me == player.storage.olchenglie_viewer) {
						dialog.addAuto(content);
					} else {
						return "有" + get.cnNumber(content.length) + "张扣置的“骋烈”牌";
					}
				}
			},
			content(content, player) {
				var content = player.getExpansions("olchenglie");
				if (content && content.length) {
					if (game.me == player.storage.olchenglie_viewer) {
						return get.translation(content);
					}
					return "有" + get.cnNumber(content.length) + "张扣置的“骋烈”牌";
				}
			},
		},
		subSkill: {
			effect: {
				trigger: { global: "useCardAfter" },
				forced: true,
				charlotte: true,
				forceDie: true,
				popup: false,
				filter(event, player) {
					return event.card.storage && event.card.storage.olchenglie;
				},
				async content(event, trigger, player) {
					const targets = game
						.filterPlayer(current => {
							var cards = current.getExpansions("olchenglie");
							return cards.some(i => get.color(i, false) == "red");
						})
						.sortBySeat();
					const togive = trigger.card.storage.olchenglie;
					if (targets?.length && togive.isIn()) {
						await game.doAsyncInOrder(targets, async target => {
							player.line(target);
							if (
								target.hasHistory("useCard", evt => {
									return evt.respondTo && evt.respondTo[1] == trigger.card;
								})
							) {
								return target.chooseToGive("骋烈：交给" + get.translation(togive) + "一张牌", true, "he", player);
							} else {
								return target.recover();
							}
						});
					}
					await game.doAsyncInOrder(
						game.filterPlayer(target => {
							return target.countExpansions("olchenglie");
						}),
						async target => {
							delete target.storage.olchenglie_viewer;
							return target.loseToDiscardpile(target.getExpansions("olchenglie"));
						}
					);
				},
			},
		},
	},
	//新贺齐
	
	duanbing_heqi: { audio: 1 },
	reyingzi_heqi: { audio: 1 },
	fenwei_heqi: { audio: 1 },
	lanjiang_heqi: { audio: 1 },
	
	//刘巴
	
	
	//傅肜
	
	//阿会喃
	jueman: {
		audio: 2,
		trigger: { global: "phaseEnd" },
		forced: true,
		direct: true,
		filter(event, player) {
			var history = game.getGlobalHistory("useCard", evt => {
				return get.type(evt.card) == "basic";
			});
			if (history.length < 2) {
				return false;
			}
			var users = history.slice(0, 2).map(i => i.player);
			var list = users.filter(user => user == player);
			if (list.length == 1) {
				return true;
			}
			if (list.length == 0) {
				var evtx = history[2];
				if (evtx) {
					var name = evtx.card.name,
						nature = evtx.card.nature;
					if (evtx && player.hasUseTarget({ name: name, nature: nature, isCard: true })) {
						return true;
					}
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const history = game.getGlobalHistory("useCard", evt => {
				return get.type(evt.card) == "basic";
			});
			const list = history
				.slice(0, 2)
				.map(i => i.player)
				.filter(user => user == player);
			if (list.length == 1) {
				player.logSkill("jueman");
				await player.draw();
			} else if (list.length == 0) {
				const evtx = history[2],
					name = evtx.card.name,
					nature = evtx.card.nature;
				await player.chooseUseTarget({ name: name, nature: nature, isCard: true }, true).set("logSkill", "jueman");
			}
		},
	},
	//张芝
	olbixin: {
		audio: 2,
		trigger: { global: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		onremove(player, skill) {
			let list = [skill, skill + "_basic", skill + "_trick", skill + "_equip"];
			for (let i of list) {
				player.removeStorage(i);
			}
			player.unmarkSkill(skill + "_mark");
		},
		map: { 基本: "basic", 锦囊: "trick", 装备: "equip" },
		filter(event, player) {
			const count = player.countMark("olbixin");
			if (count > 0 && event.player != player) {
				return false;
			}
			if (count > 1 && event.name == "phaseZhunbei") {
				return false;
			}
			if (count > 2) {
				return false;
			}
			const num = count >= 3 ? 3 : 1;
			const types = ["basic", "trick", "equip"].filter(type => {
				return player.countMark("olbixin_" + type) < num;
			});
			if (!types.length) {
				return false;
			}
			return lib.skill.olbixin.getList(player).length > 0;
		},
		getList(player, event) {
			const vcards = get.inpileVCardList(info => {
				if (info[0] != "basic") {
					return false;
				}
				if (player.getRoundHistory("useCard", evt => evt.card.name == info[2] && evt.card.nature === info[3]).length) {
					return false;
				}
				if (!event) {
					return player.hasUseTarget({ name: info[2], nature: info[3] });
				}
				return event.filterCard(get.autoViewAs({ name: info[2], nature: info[3] }, "unsure"), player, event);
			});
			return vcards;
		},
		async cost(event, trigger, player) {
			const types = ["basic", "trick", "equip"];
			const list = get.info(event.skill).getList(player);
			const dialog = ["###" + get.prompt("olbixin") + '###<div class="text center">摸' + get.cnNumber(player.countMark("olbixin") >= 3 ? 1 : 3) + "张牌，然后将所有指定类型的手牌当一张基本牌使用</div>"];
			dialog.push([types.map(i => get.translation(i)), "tdnodes"]);
			dialog.push([list, "vcard"]);
			const result = await player
				.chooseButton(dialog, 2)
				.set("filterButton", button => {
					const player = get.player(),
						count = player.countMark("olbixin"),
						num = count >= 3 ? 3 : 1;
					const type = typeof button.link;
					if (ui.selected.buttons.length && type == typeof ui.selected.buttons[0].link) {
						return false;
					}
					if (type == "string" && player.countMark("olbixin_" + lib.skill.olbixin.map[button.link]) >= num) {
						return false;
					}
					if (type != "string" && !player.hasUseTarget({ name: button.link[2], nature: button.link[3] })) {
						return false;
					}
					return true;
				})
				.set("ai", button => {
					const { player, list } = get.event();
					const type = typeof button.link;
					if (type == "string") {
						return (1.2 - list.indexOf(lib.skill.olbixin.map[button.link])) * 10;
					}
					return player.getUseValue({
						name: button.link[2],
						nature: button.link[3],
					});
				})
				.set(
					"list",
					types
						.map(i => [
							i,
							player
								.getCards("h", { type: i })
								.map(i => get.value(i))
								.reduce((p, c) => p + c, 0),
						])
						.sort((a, b) => a[1] - b[1])
						.map(i => i[0])
				)
				.forResult();
			event.result = {
				bool: result?.bool,
				cost_data: result?.links,
			};
		},
		async content(event, trigger, player) {
			if (typeof event.cost_data[0] != "string") {
				event.cost_data.reverse();
			}
			let type = event.cost_data[0],
				name = event.cost_data[1][2],
				nature = event.cost_data[1][3];
			game.log(player, "声明了", type + "牌");
			type = lib.skill.olbixin.map[type];
			event.type = type;
			event.card = { name: name, nature: nature };
			player.addMark(event.name + "_" + type, 1, false);
			player.localMarkSkill("olbixin_mark", player, event);
			await player.draw(player.countMark(event.name) >= 3 ? 1 : 3);
			await game.delayx();
			if (player.hasCard(card => get.type2(card) == event.type, "h")) {
				const cards = player.getCards("h", card => get.type2(card) == event.type);
				const cardx = get.autoViewAs(event.card, cards);
				if (player.hasUseTarget(cardx, true, false)) {
					await player.chooseUseTarget(cardx, cards, true, false).set("prompt", "选择" + get.translation(cardx) + "（" + get.translation(cards) + "）的目标");
				}
			}
		},
		group: "olbixin_full",
		subSkill: {
			full: {
				audio: "olbixin",
				onChooseToUse(event) {
					if (game.online || event.olbixin_list) {
						return;
					}
					const player = event.player;
					player.localMarkSkill("olbixin_mark", player, event);
					const list = lib.skill.olbixin.getList(player, event);
					event.set("olbixin_list", list);
				},
				enable: "chooseToUse",
				filter(event, player) {
					if (event.olbixin) {
						return false;
					}
					const count = player.countMark("olbixin");
					if (count <= 2) {
						return false;
					}
					const num = count >= 3 ? 3 : 1;
					const types = ["basic", "trick", "equip"].filter(type => {
						return player.countMark("olbixin_" + type) < num;
					});
					if (!types.length) {
						return false;
					}
					return event.olbixin_list?.length > 0;
				},
				prompt: "你可以声明一种牌的类型（每种类型限三次），并选择一种你本轮未使用过且有合法目标的基本牌。你摸一张牌，然后若你有此类型的手牌，你将所有此类型的手牌当此基本牌使用。",
				chooseButton: {
					dialog(event, player) {
						const list = event.olbixin_list;
						const types = ["basic", "trick", "equip"];
						return ui.create.dialog('###笔心###<div class="text center">摸一张牌，然后将所有指定类型的手牌当一张基本牌使用</div>', [types.map(i => get.translation(i)), "tdnodes"], [list, "vcard"]);
					},
					filter(button, player) {
						const count = player.countMark("olbixin"),
							num = count >= 3 ? 3 : 1;
						const type = typeof button.link;
						if (ui.selected.buttons.length && type == typeof ui.selected.buttons[0].link) {
							return false;
						}
						if (type == "string" && player.countMark("olbixin_" + lib.skill.olbixin.map[button.link]) >= num) {
							return false;
						}
						if (type != "string" && !_status.event.getParent().filterCard({ name: button.link[2], nature: button.link[3] }, player, _status.event.getParent())) {
							return false;
						}
						return true;
					},
					select: 2,
					check(button) {
						const types = ["basic", "trick", "equip"];
						const type = typeof button.link;
						const player = _status.event.player;
						const list = types
							.map(i => [
								i,
								player
									.getCards("h", { type: i })
									.map(i => get.value(i))
									.reduce((p, c) => p + c, 0),
							])
							.sort((a, b) => a[1] - b[1])
							.map(i => i[0]);
						if (type == "string") {
							return (1.2 - list.indexOf(button.link) + Math.sqrt(3 - player.countMark("olbixin_" + lib.skill.olbixin.map[button.link]))) * 10;
						}
						if (_status.event.getParent().type != "phase") {
							return 1;
						}
						return player.getUseValue({ name: button.link[2], nature: button.link[3] });
					},
					backup(links, player) {
						if (typeof links[0] != "string") {
							links.reverse();
						}
						return {
							audio: "olbixin",
							popname: true,
							position: "h",
							filterCard: () => false,
							selectCard: -1,
							type: lib.skill.olbixin.map[links[0]],
							viewAs: { name: links[1][2], nature: links[1][3] },
							log: false,
							async precontent(event, trigger, player) {
								player.logSkill("olbixin");
								const type = lib.skill.olbixin_full_backup.type;
								game.log(player, "声明了", type, "牌");
								player.addMark("olbixin_" + type, 1, false);
								player.localMarkSkill("olbixin_mark", player, event);
								await player.draw(player.countMark("olbixin") >= 3 ? 1 : 3);
								const cards = player.getCards("h", card => get.type2(card) == lib.skill.olbixin_full_backup.type);
								const cardsx = cards.filter(i => game.checkMod(i, player, "unchanged", "cardEnabled2", player) !== false);
								if (cardsx.length && cardsx.length == cards.length) {
									event.result.cards = cards;
									await game.delayx();
								} else {
									event.cancel();
									// event.getParent().set('olbixin',true);
									event.getParent().goto(0);
									delete event.getParent().openskilldialog;
								}
							},
						};
					},
					prompt(links, player) {
						return "摸一张牌，然后将所有" + get.translation(links[0]) + "牌当做" + (get.translation(links[1][3]) || "") + get.translation(links[1][2]) + "使用";
					},
				},
				hiddenCard(player, name) {
					const count = player.countMark("olbixin");
					if (!lib.inpile.includes(name) || get.type(name) != "basic" || count < 3) {
						return false;
					}
					const types = ["basic", "trick", "equip"].filter(type => {
						return player.countMark("olbixin_" + type) < 3;
					});
					return types.length;
				},
				ai: {
					fireAttack: true,
					respondSha: true,
					respondShan: true,
					skillTagFilter(player) {
						const count = player.countMark("olbixin");
						if (count < 3) {
							return;
						}
						const types = ["basic", "trick", "equip"].filter(type => {
							return player.countMark("olbixin_" + type) < 3;
						});
						if (types.length) {
							return true;
						}
					},
					order: 1,
					result: {
						player(player) {
							if (_status.event.dying) {
								return get.attitude(player, _status.event.dying);
							}
							return 1;
						},
					},
				},
			},
			full_backup: {},
			mark: {
				intro: {
					mark(dialog, storage, player) {
						const max = player.countMark("olbixin") < 3 ? 1 : 3,
							types = ["basic", "trick", "equip"];
						dialog.addText(`剩余声明次数`);
						for (const type of types) {
							dialog.addText(`${get.translation(type)}：${max - player.countMark(`olbixin_${type}`)}`);
						}
					},
				},
			},
		},
	},
	olximo: {
		audio: 3,
		trigger: { player: "logSkill" },
		derivation: "olfeibai",
		filter(event, player) {
			return event.skill == "olbixin" && player.countMark("olbixin") < 3;
		},
		forced: true,
		logAudio(event, player) {
			return "olximo" + (1 + player.countMark("olbixin")) + ".mp3";
		},
		async content(event, trigger, player) {
			player.addMark("olbixin", 1, false);
			game.log(player, "删除了", "#g【笔心】", "描述的前五个字符");
			if (player.countMark("olbixin") === 3) {
				game.log(player, "交换了", "#g【笔心】", "方括号中的两个数字");
				//player.removeSkill('olximo');
				//game.log(player,'失去了技能','#g【洗墨】');
				player.changeSkills(["olfeibai"], ["olximo"]);
			}
		},
		ai: {
			combo: "olbixin",
		},
	},
	olfeibai: {
		audio: 2,
		trigger: {
			source: "damageBegin1",
			player: "recoverBegin",
		},
		filter(event, player) {
			var storage = player.storage.olfeibai;
			var evt = event.getParent(),
				card = event.card;
			if (evt.player != player || !card) {
				return false;
			}
			if (storage && event.name == "recover") {
				return get.color(card) != "red";
			}
			if (!storage && event.name == "damage") {
				return get.color(card) != "black";
			}
			return false;
		},
		async content(event, trigger, player) {
			player.changeZhuanhuanji("olfeibai");
			trigger.num++;
		},
		zhuanhuanji: true,
		forced: true,
		mark: true,
		marktext: "☯",
		intro: {
			content(storage, player) {
				if (storage) {
					return "转换技。当你因执行你使用的非红色牌的效果而回复体力时，此回复值+1。";
				}
				return "转换技。当你因执行你使用的非黑色牌的效果而造成伤害时，此伤害值+1。";
			},
		},
	},
	//新诸葛瑾
	olhuanshi: {
		audio: "huanshi",
		trigger: { global: "judge" },
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		logTarget: "player",
		prompt2(event, player) {
			var str = get.translation(event.player) + "的" + event.judgestr + "判定为" + get.translation(event.player.judging[0]) + "。你可以令其观看你的牌，其选择一张牌进行改判。";
			if (!player.hasSkill("olhuanshi_mark", null, null, false)) {
				str += "然后你可以重铸任意张牌。";
			}
			return str;
		},
		check(event, player) {
			if (get.attitude(player, event.player) <= 0) {
				return false;
			}
			var cards = player.getCards("he");
			var judge = event.judge(event.player.judging[0]);
			for (var i = 0; i < cards.length; i++) {
				var judge2 = event.judge(cards[i]);
				if (judge2 > judge) {
					return true;
				}
				if (_status.currentPhase != player && judge2 == judge && get.color(cards[i]) == "red" && get.useful(cards[i]) < 5) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			const judge = trigger.judge(target.judging[0]);
			const attitude = get.attitude(target, player);
			const result = await target
				.choosePlayerCard("请选择代替判定的牌", "he", "visible", true, player)
				.set("ai", function (button) {
					var card = button.link;
					var judge = _status.event.judge;
					var attitude = _status.event.attitude;
					var result = trigger.judge(card) - judge;
					var player = _status.event.player;
					if (result > 0) {
						return 20 + result;
					}
					if (result == 0) {
						if (_status.currentPhase == player) {
							return 0;
						}
						if (attitude >= 0) {
							return get.color(card) == "red" ? 7 : 0 - get.value(card);
						} else {
							return get.color(card) == "black" ? 10 : 0 + get.value(card);
						}
					}
					if (attitude >= 0) {
						return get.color(card) == "red" ? 0 : -10 + result;
					} else {
						return get.color(card) == "black" ? 0 : -10 + result;
					}
				})
				.set("filterButton", function (button) {
					var player = _status.event.target;
					var card = button.link;
					var mod2 = game.checkMod(card, player, "unchanged", "cardEnabled2", player);
					if (mod2 != "unchanged") {
						return mod2;
					}
					var mod = game.checkMod(card, player, "unchanged", "cardRespondable", player);
					if (mod != "unchanged") {
						return mod;
					}
					return true;
				})
				.set("judge", judge)
				.set("attitude", attitude)
				.forResult();
			let result2;
			if (result.bool) {
				event.card = result.links[0];
				const next = player.respond(event.card, "highlight", "noOrdering");
				next.nopopup = true;
				result2 = await next.forResult();
			} else {
				event.finish();
				return;
			}
			if (result2.bool) {
				if (trigger.player.judging[0].clone) {
					trigger.player.judging[0].clone.classList.remove("thrownhighlight");
					game.broadcast(function (card) {
						if (card.clone) {
							card.clone.classList.remove("thrownhighlight");
						}
					}, trigger.player.judging[0]);
					game.addVideo("deletenode", player, get.cardsInfo([trigger.player.judging[0].clone]));
				}
				game.cardsDiscard(trigger.player.judging[0]);
				trigger.player.judging[0] = event.card;
				trigger.orderingCards.add(event.card);
				game.log(trigger.player, "的判定牌改为", event.card);
				await game.delay(2);
			}
			if (!player.countCards("h") || player.hasSkill("olhuanshi_mark", null, null, false)) {
				event.finish();
				return;
			}
			const result3 = await player
				.chooseCard("是否重铸任意张手牌？", "操作提示：选择要重铸的牌并点击“确定”", [1, player.countCards("h")], lib.filter.cardRecastable, "allowChooseAll")
				.set("ai", function (card) {
					var player = _status.event.player,
						cards = ui.selected.cards;
					if (!player.hasSkill("olmingzhe")) {
						return 5 - get.value(card);
					}
					for (var i of cards) {
						if (get.color(i, player) == "red") {
							return 5 - get.value(card);
						}
					}
					return 7.5 - get.value(card);
				})
				.forResult();
			if (result3.bool) {
				player.addTempSkill("olhuanshi_mark");
				await player.recast(result3.cards);
			}
		},
		ai: {
			rejudge: true,
			tag: {
				rejudge: 1,
			},
		},
		subSkill: { mark: { charlotte: true } },
	},
	olhongyuan: {
		audio: "hongyuan",
		trigger: { player: "gainAfter", global: "loseAsyncAfter" },
		filter(event, player) {
			if (!player.countCards("he") || player.hasSkill("olhongyuan_blocker", null, null, false)) {
				return false;
			}
			return event.getg(player).length >= 2;
		},
		async content(event, trigger, player) {
			player.addTempSkill("olhongyuan_blocker", ["phaseZhunbeiBefore", "phaseJudgeBefore", "phaseDrawBefore", "phaseUseBefore", "phaseDiscardBefore", "phaseJieshuBefore", "phaseBefore"]);
			let selectedTargets = [];
			while (
				selectedTargets.length < 2 &&
				player.countCards("he") &&
				game.hasPlayer(target => {
					return target != player && !selectedTargets.includes(target);
				})
			) {
				const { bool, targets, cards } = await player
					.chooseCardTarget({
						prompt: "弘援：将一张牌交给一名其他角色",
						filterCard: true,
						position: "he",
						filterTarget(card, player, target) {
							return target != player && !get.event().selectedTargets.includes(target);
						},
						complexCard: true,
						complexTarget: true,
						complexSelect: true,
						ai1(card) {
							const player = get.event().player;
							if (
								!game.hasPlayer(current => {
									if (get.event().selectedTargets.includes(current)) {
										return false;
									}
									return current != player && get.attitude(player, current) > 0 && !current.hasSkillTag("nogain");
								})
							) {
								return -get.value(card);
							}
							return 4 + (player.hasSkill("olmingzhe") && get.color(card) == "red" ? 2 : 0) - Math.max(player.getUseValue(card), get.value(card, player));
						},
						ai2(target) {
							const player = _status.event.player,
								att = get.attitude(player, target);
							if (!ui.selected.cards.length) {
								return att;
							}
							const card = ui.selected.cards[0],
								val = get.value(card, target);
							if (val < 0) {
								return -att * Math.sqrt(-val);
							}
							return att * Math.sqrt(val + 2);
						},
					})
					.set("selectedTargets", selectedTargets)
					.forResult();
				if (bool) {
					const target = targets[0];
					selectedTargets.push(target);
					player.line(target);
					await player.give(cards, target);
				} else {
					break;
				}
			}
		},
		ai: { threaten: 0.8 },
		subSkill: { blocker: { charlotte: true } },
	},
	olmingzhe: {
		audio: "mingzhe",
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		forced: true,
		filter(event, player) {
			if (player.isPhaseUsing()) {
				return false;
			}
			var evt = event.getl(player);
			for (var i of evt.cards2) {
				if (get.color(i, player) == "red") {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			if (!trigger.visible) {
				const cards = trigger.getl(player).hs.filter(i => {
					return get.color(i, player) === "red";
				});
				if (cards.length > 0) {
					player.showCards(cards, `${get.translation(player)}发动了【明哲】`);
				}
			}
			player.draw();
		},
	},
	//吕范
	xindiaodu: {
		audio: "diaodu",
		group: "xindiaodu_use",
		frequent: true,
		preHidden: true,
		isFriendOf(player, target) {
			if (get.mode() == "guozhan") {
				return player.isFriendOf(target);
			}
			return player.group == target.group;
		},
		subSkill: {
			temp: { charlotte: true },
			use: {
				trigger: {
					global: "useCard",
				},
				filter(event, player) {
					return get.type(event.card) == "equip" && event.player.isIn() && lib.skill.xindiaodu.isFriendOf(player, event.player) && (player == event.player || player.hasSkill("xindiaodu")) && !event.player.hasSkill("xindiaodu_temp");
				},
				direct: true,
				async content(event, trigger, player) {
					const next = trigger.player.chooseBool("是否发动【调度】摸一张牌？");
					if (player.hasSkill("xindiaodu")) {
						next.set("frequentSkill", "xindiaodu");
					}
					if (player == trigger.player) {
						next.setHiddenSkill("xindiaodu");
					}
					const result = await next.forResult();
					if (result.bool) {
						player.logSkill("xindiaodu", trigger.player);
						await trigger.player.draw("nodelay");
						trigger.player.addTempSkill("xindiaodu_temp");
					}
				},
			},
		},
		trigger: {
			player: "phaseUseBegin",
		},
		filter(event, player) {
			return game.hasPlayer(function (current) {
				return lib.skill.xindiaodu.isFriendOf(current, player) && current.countGainableCards(player, "e") > 0;
			});
		},
		direct: true,
		async content(event, trigger, player) {
			const next = player
				.chooseTarget(get.prompt2(event.name), function (card, player, current) {
					return lib.skill.xindiaodu.isFriendOf(current, player) && current.countGainableCards(player, "e") > 0;
				})
				.setHiddenSkill(event.name);
			next.ai = function (target) {
				var num = 1;
				if (target.hasSkill("gz_xiaoji")) {
					num += 2.5;
				}
				if (target.isDamaged() && target.getEquip("baiyin")) {
					num += 2.5;
				}
				if (target.hasSkill("xuanlve")) {
					num += 2;
				}
				return num;
			};
			const result = await next.forResult();
			if (result.bool) {
				event.target1 = result.targets[0];
				player.logSkill(event.name, event.target1);
				const result2 = await player.gainPlayerCard(event.target1, "e", true).forResult();
				if (result2.bool && player.getCards("h").includes(result2.cards[0])) {
					event.card = result2.cards[0];
					const result3 = await player
						.chooseTarget("是否将" + get.translation(event.card) + "交给一名其他角色？", function (card, player, current) {
							return current != player && current != _status.event.target1;
						})
						.set("target1", event.target1)
						.forResult();
					if (result3.bool) {
						const target = result3.targets[0];
						player.line(target, "green");
						player.give(event.card, target);
					}
				} else {
					event.finish();
					return;
				}
			} else {
				event.finish();
				return;
			}
		},
	},
	//夏侯玄
	olhuanfu: {
		audio: 2,
		trigger: {
			player: "useCardToPlayered",
			target: "useCardToTargeted",
		},
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			if (player == event.player && !event.isFirstTarget) {
				return false;
			}
			if (event.olhuanfu_map && event.olhuanfu_map[player.playerid]) {
				return false;
			}
			return player.maxHp > 0 && player.countCards("he") > 0;
		},
		direct: true,
		async content(event, trigger, player) {
			const next = player
				.chooseToDiscard("he", [1, player.maxHp], get.prompt("olhuanfu"), "通过弃牌，预测" + (player == trigger.player ? "你" : get.translation(trigger.player)) + "使用的" + get.translation(trigger.card) + "能造成多少伤害。如果弃置的牌数等于总伤害，则你摸两倍的牌。", "allowChooseAll")
				.set(
					"predict",
					(function () {
						var target = trigger.target;
						if (player == target) {
							if (trigger.targets.length > 1 || player.hasShan() || get.effect(player, trigger.card, trigger.player, player) == 0) {
								return 0;
							}
						} else {
							var target = trigger.target;
							if (trigger.targets.length > 1 || target.mayHaveShan(player, "use")) {
								return 0;
							}
						}
						var num = trigger.getParent().baseDamage;
						var map = trigger.getParent().customArgs,
							id = target.playerid;
						if (map[id]) {
							if (typeof map[id].baseDamage == "number") {
								num = map[id].baseDamage;
							}
							if (typeof map[id].extraDamage == "number") {
								num += map[id].extraDamage;
							}
						}
						if (
							target.hasSkillTag("filterDamage", null, {
								player: trigger.player,
								card: trigger.card,
							})
						) {
							num = 1;
						}
						return num;
					})()
				)
				.set("ai", function (card) {
					var num = _status.event.predict,
						player = _status.event.player;
					if (ui.selected.cards.length >= num) {
						return 0;
					}
					if (
						player.countCards("he", function (card) {
							return get.value(card) < 6 + num;
						}) < num
					) {
						return 0;
					}
					return 6 + num - get.value(card);
				});
			next.logSkill = "olhuanfu";
			const result = await next.forResult();
			if (result.bool) {
				player.addTempSkill("olhuanfu_lottery");
				const evt = trigger.getParent();
				if (!evt.olhuanfu_map) {
					evt.olhuanfu_map = {};
				}
				evt.olhuanfu_map[player.playerid] = result.cards.length;
			}
		},
		ai: {
			effect: {
				target_use(card, player, target, current) {
					if (card.name == "sha" && target.hp > 0 && current < 0 && target.countCards("he") > 0) {
						return 0.7;
					}
				},
			},
		},
		subSkill: {
			lottery: {
				audio: "olhuanfu",
				trigger: { global: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					var map = event.olhuanfu_map;
					if (!map || !map[player.playerid]) {
						return false;
					}
					var num = 0;
					event.player.getHistory("sourceDamage", function (evt) {
						if (evt.card == event.card && evt.getParent().type == "card") {
							num += evt.num;
						}
					});
					return num == map[player.playerid];
				},
				async content(event, trigger, player) {
					player.draw(2 * trigger.olhuanfu_map[player.playerid]);
				},
			},
		},
	},
	olqingyi: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return (
				player.hasCard(card => {
					return lib.filter.cardDiscardable(card, player, "olqingyi");
				}, "he") && game.hasPlayer(current => lib.skill.olqingyi.filterTarget(null, player, current))
			);
		},
		selectTarget: [1, 2],
		filterTarget(card, player, target) {
			return target != player && target.hasCards("he");
		},
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const targets = event.targets;
			const list = [player];
			list.addArray(targets);
			list.sortBySeat();
			for (const target of list) {
				if (
					!target.hasCard(card => {
						return lib.filter.cardDiscardable(card, target, "olqingyi");
					}, "he")
				) {
					return;
				}
			}
			let result;
			while (true) {
				const next = player
					.chooseCardOL(list, "he", true, "清议：选择弃置一张牌", (card, player) => {
						return lib.filter.cardDiscardable(card, player, "olqingyi");
					})
					.set("ai", get.unuseful);
				result = await next.forResult();
				const lose_list = [],
					cards = [];
				for (let i = 0; i < result.length; i++) {
					const current = list[i],
						card = result[i].cards[0];
					lose_list.push([current, result[i].cards]);
					cards.push(card);
				}
				await game
					.loseAsync({
						lose_list: lose_list,
					})
					.setContent("discardMultiple");
				const type = get.type2(cards[0]);
				for (let i = 1; i < cards.length; i++) {
					if (get.type2(cards[i]) != type) {
						return;
					}
				}
				for (const target of list) {
					if (
						!target.hasCard(card => {
							return lib.filter.cardDiscardable(card, target, "olqingyi");
						}, "he")
					) {
						return;
					}
				}
				result = await player
					.chooseBool({
						prompt: "是否继续发动【清议】？",
						ai: () => true,
					})
					.forResult();
				if (!result?.bool) return;
			}
		},
		ai: {
			threaten: 1.2,
			order: 9.1,
			result: {
				player(player) {
					let min = 24;
					player.countCards("he", function (card) {
						min = Math.min(min, get.value(card));
					});
					if (ui.selected.targets.length == 1) {
						return 1 - min / 6;
					}
					return 0.75 - min / 48;
				},
				target(player, target) {
					if (
						target.hasCard(function (card) {
							return lib.filter.cardDiscardable(card, player, "olqingyi");
						}, "he")
					) {
						return -1;
					}
					return 0;
				},
			},
		},
		group: "olqingyi_gain",
		subSkill: {
			gain: {
				audio: "olqingyi",
				trigger: { player: "phaseJieshuBegin" },
				direct: true,
				filter(event, player) {
					var history = player.getHistory("useSkill", evt => evt.skill == "olqingyi");
					if (!history.length) {
						return false;
					}
					var color = false;
					for (var evt of history) {
						var list = [player];
						list.addArray(evt.targets);
						for (var target of list) {
							target.getHistory("lose", function (evtx) {
								if (color === true || evtx.getParent(2).name != "olqingyi") {
									return false;
								}
								for (var card of evtx.cards) {
									if (color === true || get.position(card, true) != "d") {
										continue;
									}
									var color2 = get.color(card, false);
									if (!color) {
										color = color2;
									} else if (color != color2) {
										color = true;
									}
								}
							});
							if (color === true) {
								return true;
							}
						}
					}
					return false;
				},
				async content(event, trigger, player) {
					const history = player.getHistory("useSkill", evt => evt.skill == "olqingyi"),
						cards = [];
					for (const evt of history) {
						const list = [player];
						list.addArray(evt.targets);
						for (const target of list) {
							target.getHistory("lose", function (evtx) {
								if (evtx.getParent(2).name != "olqingyi") {
									return false;
								}
								for (var card of evtx.cards) {
									if (get.position(card, true) == "d") {
										cards.add(card);
									}
								}
							});
						}
					}
					const result = await player
						.chooseButton(["清议：选择获得两张异色牌", cards], 2)
						.set("filterButton", function (button) {
							if (!ui.selected.buttons.length) {
								return true;
							}
							return get.color(button.link, false) != get.color(ui.selected.buttons[0].link, false);
						})
						.set("ai", function (button) {
							return get.value(button.link, _status.event.player);
						})
						.forResult();
					if (result.bool) {
						player.logSkill("olqingyi_gain");
						await player.gain(result.links, "gain2");
					}
				},
			},
		},
	},
	olzeyue: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		limited: true,
		skillAnimation: true,
		animationColor: "water",
		direct: true,
		filter(event, player) {
			var sources = [],
				history = player.actionHistory;
			for (var i = history.length - 1; i >= 0; i--) {
				if (i < history.length - 1 && history[i].isMe) {
					break;
				}
				for (var evt of history[i].damage) {
					if (evt.source && evt.source != player && evt.source.isIn()) {
						sources.add(evt.source);
					}
				}
			}
			for (var source of sources) {
				var skills = source.getStockSkills("一！", "五！");
				for (var skill of skills) {
					var info = get.info(skill);
					if (info && !info.persevereSkill && !info.charlotte && !get.is.locked(skill, source) && source.hasSkill(skill, null, null, false)) {
						return true;
					}
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			let sources = [],
				history = player.actionHistory;
			for (let i = history.length - 1; i >= 0; i--) {
				if (i < history.length - 1 && history[i].isMe) {
					break;
				}
				for (const evt of history[i].damage) {
					if (evt.source && evt.source != player && evt.source.isIn()) {
						sources.add(evt.source);
					}
				}
			}
			sources = sources.filter(function (source) {
				var skills = source.getStockSkills("一！", "五！");
				for (var skill of skills) {
					var info = get.info(skill);
					if (info && !info.persevereSkill && !info.charlotte && !get.is.locked(skill, source) && source.hasSkill(skill, null, null, false)) {
						return true;
					}
				}
				return false;
			});
			const result = await player
				.chooseTarget(get.prompt("olzeyue"), "令一名可选角色的一个非锁定技失效", function (card, player, target) {
					return _status.event.sources.includes(target);
				})
				.set("sources", sources)
				.set("ai", function (target) {
					var player = _status.event.player,
						att = get.attitude(player, target);
					if (att >= 0) {
						return 0;
					}
					return get.threaten(target, player);
				})
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				player.logSkill("olzeyue", target);
				player.awakenSkill(event.name);
				event.target = target;
				let skills = target.getStockSkills("一！", "五！");
				skills = skills.filter(function (skill) {
					var info = get.info(skill);
					if (info && !info.charlotte && !get.is.locked(skill, target) && target.hasSkill(skill, null, null, false)) {
						return true;
					}
				});
				let result2;
				if (skills.length == 1) {
					event._result = { control: skills[0] };
				} else {
					result2 = await player
						.chooseControl(skills)
						.set("prompt", "令" + get.translation(target) + "的一个技能失效")
						.forResult();
				}
				const skill = skills.length == 1 ? event._result.control : result2.control;
				target.disableSkill("olzeyue_" + player.playerid, skill);
				target.storage["olzeyue_" + player.playerid] = true;
				player.addSkill("olzeyue_round");
				player.markAuto("olzeyue_round", [target]);
				if (!player.storage.olzeyue_map) {
					player.storage.olzeyue_map = {};
				}
				player.storage.olzeyue_map[target.playerid] = 0;
				game.log(target, "的技能", "#g【" + get.translation(skill) + "】", "被失效了");
			} else {
				event.finish();
				return;
			}
		},
		ai: { threaten: 3 },
		subSkill: {
			round: {
				charlotte: true,
				trigger: { global: "roundEnd" },
				filter(event, player) {
					var storage = player.getStorage("olzeyue_round");
					for (var source of storage) {
						if (source.isIn() && source.canUse("sha", player, false)) {
							return true;
						}
					}
					return false;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					event.targets = player.storage.olzeyue_round.slice(0).sortBySeat();
					event.target = event.targets.shift();
					event.forceDie = true;
					while (true) {
						const target = event.target;
						const map = player.storage.olzeyue_map;
						if (target.storage["olzeyue_" + player.playerid]) {
							map[target.playerid]++;
						}
						event.num = map[target.playerid] - 1;
						if (event.num <= 0) {
							event.finish();
							return;
						}
						while (true) {
							event.num--;
							await target.useCard(player, { name: "sha", isCard: true }, false, "olzeyue_round");
							const key = "olzeyue_" + player.playerid;
							if (
								target.storage[key] &&
								player.hasHistory("damage", function (evt) {
									return evt.card.name == "sha" && evt.getParent().type == "card" && evt.getParent(3) == event;
								})
							) {
								for (const skill in target.disabledSkills) {
									if (target.disabledSkills[skill].includes(key)) {
										game.log(target, "恢复了技能", "#g【" + get.translation(skill) + "】");
									}
								}
								delete target.storage[key];
								target.enableSkill(key);
							}
							if (event.num > 0 && player.isIn() && target.isIn() && target.canUse("sha", player, false)) {
								continue;
							} else if (event.targets.length > 0) {
								event.target = event.targets.shift();
								break;
							} else {
								return;
							}
						}
					}
				},
			},
		},
	},
	//邓忠
	dzkanpo: {
		audio: 2,
		trigger: { source: "damageSource" },
		filter(event, player) {
			return event.getParent()?.type == "card" && event.card?.name == "sha" && event.player?.hasCards("he");
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const suit = get.suit(trigger.card),
				target = event.targets[0];
			game.log(player, "观看了", target, "的手牌");
			if (target.hasCards("h", card => card.suit == suit)) {
				await player
					.gainPlayerCard({
						target,
						position: "h",
						visible: true,
						forced: true,
						filterButton(button) {
							const { target, suit } = get.event();
							return get.suit(button.link, target) == suit;
						},
					})
					.set("suit", suit)
					.set("target", target)
					.forResult();
			} else {
				await player.viewHandcards(target);
			}
		},
		group: "dzkanpo_sha",
		subSkill: {
			sha: {
				audio: "dzkanpo",
				enable: "chooseToUse",
				usable: 1,
				viewAs: { name: "sha" },
				viewAsFilter(player) {
					return player.countCards("hs") > 0;
				},
				filterCard: true,
				position: "hs",
				prompt: "将一张手牌当做【杀】使用",
				check(card) {
					return 6 - get.value(card);
				},
				ai: {
					respondSha: true,
					skillTagFilter(player) {
						if (player.getStat("skill").dzkanpo_sha) {
							return false;
						}
						if (!player.countCards("hs")) {
							return false;
						}
					},
				},
			},
		},
	},
	dzgengzhan: {
		audio: 2,
		trigger: { global: ["phaseJieshuBegin", "loseAfter", "loseAsyncAfter"] },
		filter(event, player) {
			if (event.name == "phaseJieshu") {
				return player != event.player && !event.player.hasHistory("useCard", evt => evt.card.name == "sha");
			}
			if (player.hasSkill("dzgengzhan_used", null, null, false)) {
				return false;
			}
			if (event.type != "discard" || event.getlx === false || player == _status.currentPhase || !event.isPhaseUsing()) {
				return false;
			}
			return event.cards?.some(card => get.position(card, true) == "d" && get.name(card, event.hs?.includes(card) ? event.player : false) == "sha");
		},
		async cost(event, trigger, player) {
			if (trigger.name == "phaseJieshu") {
				event.result = {
					bool: true,
				};
			} else {
				event.result = await player
					.chooseBool({
						prompt: `更战：随机获得其中一张【杀】`,
						ai: () => true,
					})
					.forResult();
			}
		},
		async content(event, trigger, player) {
			if (trigger.name == "phaseJieshu") {
				player.addTempSkill(event.name + "_effect", { player: "phaseUseAfter" });
				player.addMark(event.name + "_effect", 1, false);
				await game.delayx();
			} else {
				player.addTempSkill(event.name + "_used");
				const cards = trigger.cards.filter(card => get.position(card, true) == "d" && get.name(card, trigger.hs?.includes(card) ? trigger.player : false) == "sha").randomGets(1);
				if (cards.length) {
					await player.gain({ cards, animate: "gain2" });
				}
			}
		},
		subSkill: {
			used: { charlotte: true },
			effect: {
				onremove: true,
				charlotte: true,
				mod: {
					cardUsable(card, player, num) {
						if (card.name == "sha") {
							return num + player.countMark("dzgengzhan_effect");
						}
					},
				},
				intro: { content: "使用杀的次数上限+#" },
			},
		},
	},
	//王衍
	yangkuang: {
		audio: 2,
		trigger: { player: "recoverEnd" },
		filter(event, player) {
			return player.isHealthy();
		},
		logTarget(event, player) {
			return _status.currentPhase || player;
		},
		check(event, player) {
			var target = _status.currentPhase || player;
			if (get.attitude(player, target) > 0) {
				return true;
			}
			if (player.countCards("h") > target.countCards("h")) {
				return true;
			}
			if (!target.getCardUsable("sha")) {
				return true;
			}
			return false;
		},
		async content(event, trigger, player) {
			await player.chooseUseTarget("jiu", true);
			const target = _status.currentPhase;
			if (target) {
				await target.draw("nodelay");
			}
			await player.draw();
		},
	},
	cihuang: {
		audio: 2,
		trigger: {
			global: ["eventNeutralized", "shaMiss"],
		},
		direct: true,
		filter(event, player) {
			if (event.player != _status.currentPhase || !event.targets || event.targets.length != 1 || event.type != "card" || !player.countCards("he")) {
				return false;
			}
			return lib.skill.cihuang.getList(player, event.player, true);
		},
		getList(player, target, bool) {
			var natures = lib.inpile_nature.slice(0);
			var tricks = [];
			for (var name of lib.inpile) {
				var info = lib.card[name];
				if (!info || info.type != "trick" || info.notarget || (info.selectTarget && info.selectTarget != 1 && (info.selectTarget != -1 || !info.toself))) {
					continue;
				}
				tricks.push(name);
			}
			var history = player.actionHistory;
			for (var i = history.length - 1; i >= 0; i--) {
				var info = history[i];
				for (var evt of info.useCard) {
					var name = evt.card.name;
					if (name == "sha") {
						if (evt.card.nature) {
							natures.remove(evt.card.nature);
						}
					} else {
						tricks.remove(name);
					}
				}
				if (info.isRound) {
					break;
				}
			}
			var vcards = [];
			for (var i of natures) {
				if (
					player.canUse(
						{
							name: "sha",
							nature: i,
							isCard: true,
						},
						target
					)
				) {
					if (bool) {
						return true;
					} else {
						vcards.push(["基本", "", "sha", i]);
					}
				}
			}
			for (var i of tricks) {
				if (
					player.canUse(
						{
							name: i,
							isCard: true,
						},
						target
					)
				) {
					if (bool) {
						return true;
					} else {
						vcards.push(["锦囊", "", i]);
					}
				}
			}
			if (bool) {
				return false;
			}
			return vcards;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			const list = lib.skill.cihuang.getList(player, target);
			if (_status.connectMode) {
				game.broadcastAll(function () {
					_status.noclearcountdown = true;
				});
			}
			const result = await player
				.chooseButton([get.prompt("cihuang", target), '<div class="text center">将一张牌当以下的一张牌对' + get.translation(target) + "使用</div>", [list, "vcard"]])
				.set("ai", function (button) {
					var card = {
							name: button.link[2],
							nature: button.link[3],
							storage: { cihuang: true },
						},
						player = _status.event.player,
						target = _status.event.getTrigger().player;
					let eff = get.effect(target, card, player, player);
					if (card.name == "jiedao" && get.attitude(player, target) > 0) {
						eff -= 10;
					}
					return eff;
				})
				.forResult();
			let result2;
			if (result.bool) {
				const card = {
					name: result.links[0][2],
					nature: result.links[0][3],
					storage: { cihuang: true },
				};
				event.card = card;
				result2 = await player
					.chooseCard("hes", "雌黄：将一张牌当" + get.translation(card) + "对" + get.translation(trigger.player) + "使用", function (card, player) {
						return player.canUse(get.autoViewAs(_status.event.getParent().card, [card]), _status.event.target, false);
					})
					.set("target", trigger.player)
					.set("ai", function (card) {
						if (get.effect(_status.event.target, get.autoViewAs(_status.event.getParent().card, [card]), player) <= 0) {
							return false;
						}
						return 6 - get.value(card);
					})
					.forResult();
			} else {
				event._result = { bool: false };
			}
			if (_status.connectMode) {
				game.broadcastAll(function () {
					delete _status.noclearcountdown;
					game.stopCountChoose();
				});
			}
			if (result2?.bool) {
				const next = player.useCard(get.autoViewAs(event.card, result2.cards), result2.cards, false, trigger.player, "cihuang");
				next.oncard = function (card, player) {
					_status.event.directHit.addArray(game.filterPlayer());
				};
				await next;
			}
		},
		ai: {
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				return arg && arg.card && arg.card.storage && arg.card.storage.cihuang;
			},
		},
	},
	sanku: {
		audio: 2,
		trigger: { player: "dying" },
		forced: true,
		group: "sanku_nogain",
		async content(event, trigger, player) {
			await player.loseMaxHp();
			const num = player.maxHp - player.hp;
			if (num > 0) {
				await player.recover(num);
			}
		},
		ai: { halfneg: true },
		subSkill: {
			nogain: {
				audio: "sanku",
				trigger: { player: "gainMaxHpBegin" },
				forced: true,
				async content(event, trigger, player) {
					trigger.cancel();
				},
			},
		},
	},
	//霍峻
	
	
	//曹宪曹华
	huamu: {
		audio: 6,
		trigger: { player: "useCardAfter" },
		locked: false,
		filter(event, player) {
			if (
				!player.hasHistory("lose", function (evt) {
					const evtx = evt.relatedEvent || evt.getParent();
					return evt.hs.length > 0 && evtx == event;
				}) ||
				!event.cards.filterInD("oe").length
			) {
				return false;
			}
			var history = game.getGlobalHistory("useCard");
			var index = history.indexOf(event);
			if (index < 1) {
				return false;
			}
			return get.color(event.card) != get.color(history[index - 1].card);
		},
		prompt2: event => "将" + get.translation(event.cards.filterInD("oe")) + "置于武将牌上",
		check(event, player) {
			if (
				!game.hasPlayer(function (current) {
					return current.hasSkill("qianmeng", null, null, false) && get.attitude(player, current) > 0;
				})
			) {
				return false;
			}
			var cards = event.cards.filterInD("e");
			if (!cards.length) {
				return true;
			}
			var card = cards[0];
			if (get.owner(card) == player) {
				if (get.value(card, player) <= 0) {
					return true;
				}
				var subtype = get.subtype(card);
				if (
					player.hasCard("hs", function (card) {
						return get.subtype(card) == subtype && player.canUse(card, player) && get.effect(player, card, player, player) > 0;
					})
				) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const cards = trigger.cards.filterInD("oe");
			player.addToExpansion({ cards, animate: "gain2", gaintag: ["huamu"] });
		},
		ai: {
			reverseOrder: true,
			combo: "qianmeng",
		},
		mod: {
			aiOrder(player, card, num) {
				if (typeof card == "object") {
					var history = game.getGlobalHistory("useCard");
					if (!history.length) {
						return;
					}
					var evt = history[history.length - 1];
					if (evt && evt.card && get.color(evt.card) != get.color(card)) {
						return num + 4;
					}
				}
			},
		},
		marktext: "木",
		intro: {
			name: "灵杉&玉树",
			markcount(storage, player) {
				var red = [],
					black = [];
				var cards = player.getExpansions("huamu");
				for (var i of cards) {
					var color = get.color(i, false);
					(color == "red" ? red : black).push(i);
				}
				return "" + black.length + "/" + red.length;
			},
			content: "expansion",
			mark(dialog, storage, player) {
				var red = [],
					black = [];
				var cards = player.getExpansions("huamu");
				for (var i of cards) {
					var color = get.color(i, false);
					(color == "red" ? red : black).push(i);
				}
				if (black.length) {
					dialog.addText("灵杉");
					dialog.addSmall(black);
				}
				if (red.length) {
					dialog.addText("玉树");
					dialog.addSmall(red);
				}
			},
		},
	},
	qianmeng: {
		audio: 2,
		trigger: {
			global: ["loseAfter", "equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		filter(event, player) {
			if (event.name == "addToExpansion") {
				if (event.gaintag.includes("huamu")) {
					var cards = event.player.getExpansions("huamu"),
						red = cards.filter(function (i) {
							return get.color(i, false) == "red";
						});
					if (cards.length == red.length || red.length == 0 || cards.length == red.length * 2) {
						return true;
					}
				}
			}
			if (event.name == "lose" && event.getlx !== false) {
				for (var i in event.gaintag_map) {
					if (event.gaintag_map[i].includes("huamu")) {
						var cards = event.player.getExpansions("huamu"),
							red = cards.filter(function (i) {
								return get.color(i, false) == "red";
							});
						return cards.length == red.length || red.length == 0 || cards.length == red.length / 2;
					}
				}
				return false;
			}
			return (
				game.getGlobalHistory("cardMove", function (evt) {
					if (evt.name != "lose" || event != evt.getParent()) {
						return false;
					}
					for (var i in evt.gaintag_map) {
						if (evt.gaintag_map[i].includes("huamu")) {
							var cards = evt.player.getExpansions("huamu"),
								red = cards.filter(function (i) {
									return get.color(i, false) == "red";
								});
							return cards.length == red.length || red.length == 0 || cards.length == red.length / 2;
						}
					}
					return false;
				}).length > 0
			);
		},
		forced: true,
		async content(event, trigger, player) {
			player.draw();
		},
		ai: { combo: "huamu" },
	},
	liangyuan: {
		audio: 2,
		enable: "chooseToUse",
		hiddenCard(player, name) {
			if (player.getStorage("liangyuan_used").includes(name)) {
				return false;
			}
			if (name == "tao") {
				return game.hasPlayer(function (current) {
					var storage = current.getExpansions("huamu");
					return (
						storage.length > 0 &&
						storage.filter(function (i) {
							return get.color(i, false) == "red";
						}).length > 0
					);
				});
			} else if (name == "jiu") {
				return game.hasPlayer(function (current) {
					var storage = current.getExpansions("huamu");
					return (
						storage.length > 0 &&
						storage.filter(function (i) {
							return get.color(i, false) == "black";
						}).length > 0
					);
				});
			}
			return false;
		},
		filter(event, player) {
			if (event.type == "wuxie") {
				return false;
			}
			if (
				!player.getStorage("liangyuan_used").includes("tao") &&
				event.filterCard(get.autoViewAs({ name: "tao" }, "unsure"), player, event) &&
				game.hasPlayer(function (current) {
					var storage = current.getExpansions("huamu");
					return (
						storage.length > 0 &&
						storage.filter(function (i) {
							return get.color(i, false) == "red";
						}).length > 0
					);
				})
			) {
				return true;
			}
			if (
				!player.getStorage("liangyuan_used").includes("jiu") &&
				event.filterCard(get.autoViewAs({ name: "jiu" }, "unsure"), player, event) &&
				game.hasPlayer(function (current) {
					var storage = current.getExpansions("huamu");
					return (
						storage.length > 0 &&
						storage.filter(function (i) {
							return get.color(i, false) == "black";
						}).length > 0
					);
				})
			) {
				return true;
			}
			return false;
		},
		chooseButton: {
			dialog() {
				return ui.create.dialog("良缘", [["tao", "jiu"], "vcard"], "hidden");
			},
			filter(button, player) {
				var evt = _status.event.getParent();
				var name = button.link[2],
					color = name == "tao" ? "red" : "black";
				if (player.getStorage("liangyuan_used").includes(name)) {
					return false;
				}
				var cards = [];
				game.countPlayer(function (current) {
					cards.addArray(
						current.getExpansions("huamu").filter(function (i) {
							return get.color(i, false) == color;
						})
					);
				});
				if (!cards.length) {
					return false;
				}
				var card = get.autoViewAs({ name: name }, cards);
				return evt.filterCard(card, player, evt);
			},
			check(button) {
				if (_status.event.getParent().type != "phase") {
					return 1;
				}
				var player = _status.event.player;
				var name = button.link[2],
					color = name == "tao" ? "red" : "black";
				var cards = [];
				game.countPlayer(function (current) {
					cards.addArray(
						current.getExpansions("huamu").filter(function (i) {
							return get.color(i, false) == color;
						})
					);
				});
				var card = get.autoViewAs({ name: name }, cards);
				return player.getUseValue(card, null, true);
			},
			backup(links, player) {
				var name = links[0][2],
					color = name == "tao" ? "red" : "black";
				var cards = [];
				game.countPlayer(function (current) {
					cards.addArray(
						current.getExpansions("huamu").filter(function (i) {
							return get.color(i, false) == color;
						})
					);
				});
				if (!cards.length) {
					return false;
				}
				var card = get.autoViewAs({ name: name }, cards);
				return {
					viewAs: card,
					color: color,
					selectCard: -1,
					filterCard: () => false,
					log: false,
					async precontent(event, trigger, player) {
						player.addTempSkill("liangyuan_used", "roundStart");
						player.markAuto("liangyuan_used", event.result.card.name);
						player.logSkill("liangyuan");
						var list = [],
							color = lib.skill.liangyuan_backup.color;
						var cards = [];
						game.countPlayer(function (current) {
							var cardsx = current.getExpansions("huamu").filter(function (i) {
								return get.color(i, false) == color;
							});
							if (cardsx.length) {
								cards.addArray(cardsx);
								list.push([current, cardsx]);
								current.$throw(cardsx);
								game.log(current, "将", cardsx, "化作“" + (color == "black" ? "灵杉" : "玉树") + "”良缘");
							}
						});
						event.result.cards = cards;
						event.result._apply_args = { throw: false };
						await game
							.loseAsync({
								lose_list: list,
							})
							.setContent("chooseToCompareLose");
					},
				};
			},
			prompt(links, player) {
				var name = links[0][2],
					color = name == "tao" ? "玉树" : "灵杉";
				return "将场上所有的“" + color + "”当做【" + get.translation(name) + "】使用";
			},
		},
		subSkill: { used: { charlotte: true, onremove: true } },
		ai: {
			order(item, player) {
				if (!player) {
					player = _status.event.player;
				}
				return (
					get.order({
						name: lib.skill.liangyuan.hiddenCard(player, "jiu") ? "jiu" : "tao",
					}) + 4
				);
			},
			result: {
				player(player) {
					if (_status.event.dying) {
						return get.attitude(player, _status.event.dying);
					}
					return 1;
				},
			},
			combo: "huamu",
			threaten: 3,
		},
	},
	jisi: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		direct: true,
		limited: true,
		skillAnimation: true,
		animationColor: "metal",
		filter(event, player) {
			var skills = player.getStockSkills("一！", "五！").filter(function (skill) {
				if (skill == "jisi") {
					return false;
				}
				var info = get.info(skill);
				return info && !info.charlotte;
			});
			var history = player.getAllHistory("useSkill");
			for (var i of history) {
				if (skills.includes(i.sourceSkill) || skills.includes(i.skill)) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const skills2 = [];
			const skills = player.getStockSkills("只！", "因！").filter(function (skill) {
				if (skill == "jisi") {
					return false;
				}
				var info = get.info(skill);
				return info && !info.charlotte;
			});
			const history = player.getAllHistory("useSkill");
			for (const i of history) {
				if (skills.includes(i.sourceSkill)) {
					skills2.add(i.sourceSkill);
				}
				if (skills.includes(i.skill)) {
					skills2.add(i.skill);
				}
				if (skills.length == skills2.length) {
					break;
				}
			}
			event.skills2 = skills2;
			let str = "令一名其他角色获得";
			for (let i = 0; i < skills2.length; i++) {
				str += "〖" + get.translation(skills2[i]) + "〗";
				if (i != skills2.length - 1) {
					str += ";";
				}
			}
			if (skills2.length > 1) {
				str += "中的一个技能";
			}
			str += "然后你";
			if (player.countCards("h") > 0) {
				str += "弃置所有手牌，并";
			}
			str += "视为对其使用一张【杀】";
			const result = await player
				.chooseTarget(get.prompt("jisi"), str, lib.filter.notMe)
				.set("ai", function (target) {
					if (!_status.event.goon) {
						return false;
					}
					var att = get.attitude(player, target);
					if (att < 4) {
						return false;
					}
					var eff = get.effect(target, { name: "sha", isCard: true }, player, player);
					if (eff >= 0) {
						return att + eff;
					}
					if (target.hp <= 2) {
						return false;
					}
					return att / Math.max(1, -eff);
				})
				.set(
					"goon",
					(function () {
						if (player.hasUnknown() || player.identity == "nei") {
							return false;
						}
						var hs = player.getCards("h");
						if (!hs.length || get.value(hs, player) <= 9 - player.hp) {
							return true;
						}
						return false;
					})()
				)
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				event.target = target;
				player.logSkill("jisi", target);
				player.awakenSkill(event.name);
				const list = event.skills2;
				if (!list.length) return;
				const result2 =
					list.length > 1
						? await player
								.chooseControl(list)
								.set("prompt", "令" + get.translation(target) + "获得一个技能")
								.set("ai", () => _status.event.choice)
								.set("choice", list.includes("qianmeng") ? "qianmeng" : list.randomGet())
								.forResult()
						: { control: list[0] };
				target.addSkills(result2.control);
				const num = player.countCards("h");
				if (num > 0) {
					await player.chooseToDiscard("h", num, true);
				}
				if (player.canUse("sha", target, false)) {
					await player.useCard(
						false,
						target,
						{
							name: "sha",
							isCard: true,
						},
						"noai"
					);
				}
			} else {
				event.finish();
				return;
			}
		},
	},
	//周处
	
	
	//赵俨
	
	//群马超
	olzhuiji: {
		mod: {
			globalFrom(from, to) {
				if (from.hp >= to.hp) {
					return -Infinity;
				}
			},
		},
		audio: "zhuiji",
		trigger: { player: "useCardToPlayered" },
		filter(event, player) {
			return event.card.name == "sha" && event.target.countCards("he") > 0 && get.distance(player, event.target) == 1;
		},
		forced: true,
		logTarget: "target",
		async content(event, trigger, player) {
			const target = trigger.target;
			event.target = target;
			let result;
			if (target.countCards("e") == 0) {
				event._result = { index: 0 };
				result = event._result;
			} else {
				result = await target
					.chooseControl()
					.set("choiceList", ["弃置一张牌", "重铸装备区的所有牌"])
					.set("ai", function (card) {
						var min = Infinity,
							equ = 0,
							es = player.getCards("e"),
							hs = player.getCards("he");
						for (var i of hs) {
							var val = get.value(i);
							min = Math.min(min, val);
							if (es.includes(i)) {
								equ += val;
							}
						}
						equ /= es.length;
						if (min < equ - 1) {
							return 0;
						}
						return 1;
					})
					.forResult();
			}
			if (result.index == 0) {
				await target.chooseToDiscard("he", true);
			} else {
				await target.recast(target.getCards("e", lib.filter.cardRecastable));
			}
		},
	},
	//蒲元
	
	
	//蒲元衍生
	zhaogujing_skill: {
		equipSkill: true,
		trigger: { player: "phaseUseEnd" },
		direct: true,
		filter(event, player) {
			return player.hasCard(function (card) {
				if (_status.connectMode) {
					return true;
				}
				var type = get.type(card, null, player);
				return type == "basic" || type == "trick";
			}, "h");
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCard("h", get.prompt("zhaogujing_skill"), "展示并视为使用一张基本牌或普通锦囊牌", function (card, player) {
					var type = get.type(card, null, player);
					return type == "basic" || type == "trick";
				})
				.set("ai", function (card) {
					var player = _status.event.player,
						name = get.name(card, player);
					if (name == "jiu") {
						return 0;
					}
					return player.getUseValue({
						name: name,
						nature: get.nature(card, player),
						isCard: true,
					});
				})
				.forResult();
			if (result.bool) {
				player.logSkill("zhaogujing_skill");
				await player.showCards(result.cards, get.translation(player) + "发动了【照骨镜】");
				const card = {
					name: get.name(result.cards[0], player),
					nature: get.nature(result.cards[0], player),
					isCard: true,
				};
				await player.chooseUseTarget(card, true, false);
			}
		},
	},
	sanlve_skill: {
		equipSkill: true,
		mod: {
			maxHandcard(player, num) {
				return num + 1;
			},
			attackRange(player, num) {
				return num + 1;
			},
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + 1;
				}
			},
		},
	},
	xuwangzhimian: {
		equipSkill: true,
		trigger: { player: "phaseDrawBegin2" },
		forced: true,
		filter(event, player) {
			return !event.numFixed;
		},
		async content(event, trigger, player) {
			trigger.num += 2;
		},
		mod: {
			maxHandcard(player, num) {
				return num - 1;
			},
		},
	},
	shufazijinguan_skill: {
		equipSkill: true,
		trigger: {
			player: "phaseZhunbeiBegin",
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("shufazijinguan"), "对一名其他角色造成1点伤害", function (card, player, target) {
					return player != target;
				})
				.set("ai", function (target) {
					return get.damageEffect(target, player, player);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("shufazijinguan_skill", result.targets[0]);
				await result.targets[0].damage();
			}
		},
	},
	qimenbagua: {
		equipSkill: true,
		trigger: { target: "useCardToBefore" },
		forced: true,
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			if (player.hasSkillTag("unequip2")) {
				return false;
			}
			if (
				event.player.hasSkillTag("unequip", false, {
					name: event.card ? event.card.name : null,
					target: player,
					card: event.card,
				})
			) {
				return false;
			}
			return true;
		},
		async content(event, trigger, player) {
			trigger.cancel();
		},
		ai: {
			effect: {
				target(card, player, target) {
					if (card.name != "sha") {
						return;
					}
					if (
						target.hasSkillTag("unequip2") ||
						player.hasSkillTag("unequip", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						}) ||
						player.hasSkillTag("unequip_ai", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						})
					) {
						return;
					}
					return "zeroplayertarget";
				},
			},
		},
	},
	guofengyupao: {
		equipSkill: true,
		mod: {
			targetEnabled(card, player, target) {
				if (player == target || get.type(card) != "trick") {
					return;
				}
				if (target.hasSkillTag("unequip2")) {
					return;
				}
				if (
					player.hasSkillTag("unequip", false, {
						name: card ? card.name : null,
						target: player,
						card: card,
					})
				) {
					return;
				}
				return false;
			},
		},
	},
	hongmianbaihuapao_skill: {
		equipSkill: true,
		trigger: {
			player: "damageBegin4",
		},
		filter(event, player) {
			if (!event.hasNature("linked")) {
				return false;
			}
			if (player.hasSkillTag("unequip2")) {
				return false;
			}
			if (
				event.source &&
				event.source.hasSkillTag("unequip", false, {
					name: event.card ? event.card.name : null,
					target: player,
					card: event.card,
				})
			) {
				return false;
			}
			return true;
		},
		forced: true,
		async content(event, trigger, player) {
			trigger.cancel();
		},
		ai: {
			nofire: true,
			nothunder: true,
			effect: {
				target(card, player, target, current) {
					if (!get.tag(card, "natureDamage")) {
						return;
					}
					if (
						!target.hasSkillTag("unequip2") &&
						!player.hasSkillTag("unequip", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						}) &&
						!player.hasSkillTag("unequip_ai", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						})
					) {
						return "zeroplayertarget";
					}
				},
			},
		},
	},
	linglongshimandai_skill: {
		equipSkill: true,
		trigger: {
			target: "useCardToTargeted",
		},
		filter(event, player) {
			if ((event.targets && event.targets.length > 1) || event.player == player) {
				return false;
			}
			if (player.hasSkillTag("unequip2")) {
				return false;
			}
			var evt = event.getParent();
			if (
				evt.player &&
				evt.player.hasSkillTag("unequip", false, {
					name: evt.card ? evt.card.name : null,
					target: player,
					card: evt.card,
				})
			) {
				return false;
			}
			return true;
		},
		audio: true,
		check(event, player) {
			return get.effect(player, event.card, event.player, player) <= 0;
		},
		prompt2: event => "进行一次判定。若结果为♥，则" + get.translation(event.card) + "对你无效",
		async content(event, trigger, player) {
			const next = player.judge("linglongshimandai", function (card) {
				return get.suit(card) == "heart" ? 1.5 : -0.5;
			});
			next.judge2 = function (result) {
				return result.bool ? true : false;
			};
			const result = await next.forResult();
			if (result.judge > 0) {
				trigger.getParent().excluded.add(player);
			}
		},
		ai: {
			effect: {
				target_use(card, player, target, effect) {
					if (
						effect > 0 ||
						player.hasSkillTag("unequip", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						}) ||
						player.hasSkillTag("unequip_ai", false, {
							name: card ? card.name : null,
							target: player,
							card: card,
						})
					) {
						return;
					}
					return 0.75;
				},
			},
		},
	},
	bintieshuangji_skill: {
		equipSkill: true,
		trigger: { player: "shaMiss" },
		filter(event, player) {
			return player.hp > 0;
		},
		prompt2(event, player) {
			var prompt = "失去1点体力，然后";
			var cards = event.cards.filterInD();
			if (cards.length) {
				prompt += "获得" + get.translation(cards) + "、";
			}
			prompt += "摸一张牌、本回合使用【杀】的次数上限+1";
			return prompt;
		},
		check(event, player) {
			if (get.effect(player, { name: "losehp" }, player, player) > 0) {
				return true;
			}
			return player.hp > event.target.hp && event.cards.filterInD().length > 0;
		},
		async content(event, trigger, player) {
			await player.loseHp();
			const cards = trigger.cards.filterInD();
			if (cards.length) {
				await player.gain(cards, "gain2");
			}
			await player.draw();
			player.addTempSkill("bintieshuangji_skill_effect");
			player.addMark("bintieshuangji_skill_effect", 1, false);
		},
		subSkill: {
			effect: {
				charlotte: true,
				intro: { content: "使用【杀】的次数上限+#" },
				onremove: true,
				mod: {
					cardUsable(card, player, num) {
						if (card.name == "sha") {
							return num + player.countMark("bintieshuangji_skill_effect");
						}
					},
				},
			},
		},
	},
	chixueqingfeng: {
		equipSkill: true,
		trigger: { player: "useCardToPlayered" },
		filter(event) {
			return event.card.name == "sha";
		},
		logTarget: "target",
		forced: true,
		async content(event, trigger, player) {
			const target = trigger.target;
			target.addTempSkill("chixueqingfeng2");
			target.markAuto("chixueqingfeng2", [trigger.card]);
		},
		ai: {
			unequip_ai: true,
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				if (arg && arg.card && arg.card.name == "sha") {
					return true;
				}
				return false;
			},
		},
	},
	chixueqingfeng2: {
		equipSkill: true,
		trigger: { global: "useCardAfter" },
		forced: true,
		charlotte: true,
		popup: false,
		firstDo: true,
		onremove: true,
		filter(event, player) {
			return player.storage.chixueqingfeng2 && player.storage.chixueqingfeng2.includes(event.card);
		},
		async content(event, trigger, player) {
			player.storage.chixueqingfeng2.remove(trigger.card);
			if (!player.storage.chixueqingfeng2.length) {
				player.removeSkill("chixueqingfeng2");
			}
		},
		mark: true,
		marktext: "※",
		intro: {
			content: "防具技能无效，且不能使用或打出手牌",
		},
		mod: {
			cardEnabled2(card) {
				if (get.position(card) == "h") {
					return false;
				}
			},
		},
		ai: {
			unequip2: true,
		},
	},
	guilongzhanyuedao: {
		equipSkill: true,
		trigger: { player: "useCard" },
		forced: true,
		filter(event, player) {
			return event.card && event.card.name == "sha" && get.color(event.card) == "red";
		},
		async content(event, trigger, player) {
			trigger.directHit.addArray(game.players);
		},
		ai: {
			unequip_ai: true,
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				if (arg && arg.card && arg.card.name == "sha" && get.color(arg.card) == "red") {
					return true;
				}
				return false;
			},
		},
	},
	wushuangfangtianji_skill: {
		equipSkill: true,
		trigger: {
			source: "damageSource",
		},
		filter(event, player) {
			return event.card && event.card.name == "sha" && event.getParent().type == "card";
		},
		direct: true,
		async content(event, trigger, player) {
			const target = trigger.player;
			const choices = ["摸一张牌"];
			if (
				target.hasCard(function (card) {
					return lib.filter.canBeDiscarded(card, player, target);
				}, "he")
			) {
				choices.push("弃置" + get.translation(target) + "的一张牌");
			}
			const result = await player
				.chooseControl("cancel2")
				.set("choiceList", choices)
				.set("prompt", get.prompt("wushuangfangtianji_skill"))
				.set("ai", function () {
					var player = _status.event.player,
						target = _status.event.getTrigger().player;
					if (
						target.hasCard(function (card) {
							return lib.filter.canBeDiscarded(card, player, target);
						}, "he") &&
						get.effect(target, { name: "guohe_copy2" }, player, player) > get.effect(player, { name: "draw" }, player, player)
					) {
						return 1;
					}
					return 0;
				})
				.forResult();
			if (result.control == "cancel2") {
				return;
			}
			if (result.index == 0) {
				player.logSkill("wushuangfangtianji_skill");
				await player.draw();
			} else {
				player.logSkill("wushuangfangtianji_skill", target);
				await player.discardPlayerCard(target, "he", true);
			}
		},
	},
	//芮姬
	
	
	//卫兹
	yuanzi: {
		audio: 2,
		trigger: { global: "phaseZhunbeiBegin" },
		logTarget: "player",
		round: 1,
		subfrequent: ["effect"],
		filter(event, player) {
			return player != event.player && event.player.isIn() && player.hasCards("h");
		},
		check(event, player) {
			if (event.player.hasJudge("lebu") || get.attitude(player, event.player) < 2) {
				return false;
			}
			return game.hasPlayer(function (current) {
				return current !== player && current !== event.player && event.player.inRange(current) && get.attitude(event.player, current) < 0;
			});
		},
		async content(event, trigger, player) {
			const cards = player.getCards("h"),
				target = event.targets[0];
			await player.give(cards, target);
			player.addTempSkill("yuanzi_effect");
		},
		subSkill: {
			effect: {
				charlotte: true,
				audio: "yuanzi",
				frequent: true,
				trigger: { global: "damageSource" },
				filter(event, player) {
					const source = event.source;
					return source && source == _status.currentPhase && player.countCards("h") <= source.countCards("h");
				},
				async content(event, trigger, player) {
					await player.draw(2);
				},
			},
		},
	},
	liejie: {
		audio: 2,
		trigger: { player: "damageEnd" },
		direct: true,
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		async content(event, trigger, player) {
			const source = trigger.source;
			let prompt2 = "弃置至多三张牌并摸等量的牌";
			if (source) {
				prompt2 += "，若弃置的牌中有红色牌，则弃置" + get.translation(source) + "至多等量的牌";
			}
			const next = player.chooseToDiscard("he", [1, 3], get.prompt("liejie"), prompt2);
			next.set("ai", function (card) {
				return 6 - get.value(card);
			});
			if (source) {
				next.logSkill = ["liejie", source];
			} else {
				next.logSkill = "liejie";
			}
			const result = await next.forResult();
			if (result.bool) {
				const cards = result.cards;
				await player.draw(cards.length);
				if (trigger.source) {
					const num = cards.filter(function (i) {
						return get.color(i, player) == "red";
					}).length;
					if (num > 0) {
						await player.discardPlayerCard(trigger.source, "he", [1, num]).set("forceAuto", true);
					}
				}
			}
		},
	},
	//滕芳兰
	
	
	//SP孟获
	spmanwang: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		filterCard: lib.filter.cardDiscardable,
		position: "he",
		selectCard: [1, Infinity],
		check(card) {
			var player = _status.event.player;
			var max = Math.min(player.isDamaged() ? 3 : 2, 4 - player.countMark("spmanwang"));
			if (!max && !player.hasSkill("sppanqin")) {
				return 0;
			}
			if (max == 0 && ui.selected.length > 0) {
				return 0;
			}
			return 7 - ui.selected.cards.length - get.value(card);
		},
		allowChooseAll: true,
		async content(event, trigger, player) {
			const { cards } = event;
			const num = Math.min(cards.length, 4 - player.countMark("spmanwang"));
			if (num >= 1) {
				player.addSkills("sppanqin");
			}
			if (num >= 2) {
				player.draw();
			}
			if (num >= 3) {
				player.recover();
			}
			if (num >= 4) {
				player.draw(2);
				player.removeSkills("sppanqin");
			}
		},
		intro: { content: "已经移去过#个选项" },
		ai: {
			order: 2,
			result: {
				player(player, target) {
					if (player.getUseValue({ name: "nanman" }) <= 0) {
						return 0;
					}
					if (player.getStat("skill").spmanwang && player.hasSkill("sppanqin")) {
						return 0;
					}
					return 1;
				},
			},
		},
		derivation: "sppanqin",
	},
	sppanqin: {
		audio: 2,
		trigger: { player: ["phaseUseEnd", "phaseDiscardEnd"] },
		filter(event, player) {
			var cards = [],
				bool = true;
			player.getHistory("lose", function (evt) {
				if (!bool || evt.type != "discard" || evt.getParent(event.name) != event) {
					return false;
				}
				for (var i of evt.cards2) {
					if (get.position(i, true) == "d") {
						cards.add(i);
						if (!game.checkMod(i, player, "unchanged", "cardEnabled2", player)) {
							bool = false;
						}
					}
				}
			});
			if (!bool || !cards.length) {
				return false;
			}
			return player.hasUseTarget(get.autoViewAs({ name: "nanman" }, cards));
		},
		prompt2(event, player) {
			var cards = [];
			player.getHistory("lose", function (evt) {
				if (evt.type != "discard" || evt.getParent(event.name) != event) {
					return false;
				}
				for (var i of evt.cards2) {
					if (get.position(i, true) == "d") {
						cards.add(i);
					}
				}
			});
			return "将" + get.translation(cards) + "（共计" + get.cnNumber(cards.length) + "张牌）当做【南蛮入侵】使用";
		},
		check(event, player) {
			var cards = [],
				bool = true;
			player.getHistory("lose", function (evt) {
				if (!bool || evt.type != "discard" || evt.getParent(event.name) != event) {
					return false;
				}
				for (var i of evt.cards2) {
					if (get.position(i, true) == "d") {
						cards.add(i);
						if (!game.checkMod(i, player, "unchanged", "cardEnabled2", player)) {
							bool = false;
						}
					}
				}
			});
			if (!bool || !cards.length) {
				return false;
			}
			return player.hasValueTarget(get.autoViewAs({ name: "nanman" }, cards));
		},
		async content(event, trigger, player) {
			const cards = [];
			player.getHistory("lose", function (evt) {
				if (evt.type != "discard" || evt.getParent(trigger.name) != trigger) {
					return false;
				}
				for (var i of evt.cards2) {
					if (get.position(i, true) == "d") {
						cards.add(i);
					}
				}
			});
			const next = player.chooseUseTarget(true, { name: "nanman" }, cards);
			player.addTempSkill("sppanqin_eff");
			await next;
		},
		subSkill: {
			eff: {
				trigger: { player: "useCard" },
				charlotte: true,
				forced: true,
				popup: false,
				filter(event, player) {
					return event.card.name == "nanman" && event.getParent(2).name == "sppanqin" && player.countMark("spmanwang") < 4 && player.hasSkill("spmanwang", null, null, false) && event.cards.length <= event.targets.length;
				},
				async content(event, trigger, player) {
					player.addMark("spmanwang", 1, false);
					switch (player.countMark("spmanwang")) {
						case 1:
							player.draw(2);
							player.removeSkills("sppanqin");
							break;
						case 2:
							player.recover();
							break;
						case 3:
							player.draw();
							break;
						case 4:
							player.addSkills("sppanqin");
							break;
					}
				},
			},
		},
	},
	//清河公主
	
	
	//十周年夏侯霸
	rebaobian: {
		audio: 2,
		trigger: { player: "damageEnd" },
		filter(event, player) {
			for (var i of lib.skill.rebaobian.derivation) {
				if (!player.hasSkill(i, null, null, false)) {
					return true;
				}
			}
			return false;
		},
		forced: true,
		async content(event, trigger, player) {
			for (const i of lib.skill.rebaobian.derivation) {
				if (!player.hasSkill(i, null, null, false)) {
					player.addSkills(i);
					break;
				}
			}
		},
		ai: {
			maixie: true,
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage") && !target.hasSkill("tiaoxin", null, null, false)) {
						if (!target.hasFriend()) {
							return;
						}
						if (target.hp >= 4) {
							return [0, 1];
						}
					}
				},
			},
		},
		derivation: ["tiaoxin", "olpaoxiao", "xinshensu"],
	},
	//范强张达
	yuanchou: {
		audio: 2,
		trigger: {
			player: "useCardToPlayered",
			target: "useCardToTargeted",
		},
		filter(event) {
			return event.card.name == "sha" && get.color(event.card) == "black";
		},
		forced: true,
		logTarget: "target",
		async content(event, trigger, player) {
			trigger.target.addTempSkill("qinggang2");
			trigger.target.storage.qinggang2.add(trigger.card);
		},
		ai: {
			unequip_ai: true,
			skillTagFilter(player, tag, arg) {
				if (arg && arg.name == "sha" && get.color(arg.card) == "black") {
					return true;
				}
				return false;
			},
		},
		global: "yuanchou_ai",
		subSkill: {
			ai: {
				unequip_ai: true,
				skillTagFilter(player, tag, arg) {
					if (arg && arg.name == "sha" && get.color(arg.card) == "black" && arg.target && arg.target.hasSkill("yuanchou")) {
						return true;
					}
					return false;
				},
			},
		},
	},
	juesheng: {
		audio: 2,
		enable: "phaseUse",
		limited: true,
		skillAnimation: true,
		animationColor: "orange",
		viewAs: { name: "juedou", isCard: true },
		filterCard: () => false,
		selectCard: -1,
		targetprompt2: target => {
			const player = get.player(),
				card = get.card(),
				event = get.event();
			const num = Math.max(target.getAllHistory("useCard", evt => evt.card.name == "sha").length, 1);
			if (card && card.name == "juedou" && target != player && event.skill == "juesheng") {
				return `决生 ${num}`;
			}
		},
		onChooseToUse(event) {
			event.targetprompt2.add(lib.skill.juesheng.targetprompt2);
		},
		async precontent(event, trigger, player) {
			player.awakenSkill("juesheng");
			player.addTempSkill("juesheng_counter");
		},
		ai: {
			result: {
				player(player, target) {
					let num = Math.max(target.getAllHistory("useCard", evt => evt.card.name == "sha").length, 1);
					if (num < target.hp) {
						return 0;
					}
					return num * lib.card.juedou.ai.result.player.apply(this, arguments);
				},
				target(player, target) {
					let num = Math.max(target.getAllHistory("useCard", evt => evt.card.name == "sha").length, 1);
					if (num < target.hp) {
						return 0;
					}
					let res = num * lib.card.juedou.ai.result.target.apply(this, arguments);
					if (res >= 0) {
						return 0;
					}
					return res;
				},
			},
		},
		subSkill: {
			counter: {
				trigger: { global: "damageBegin1" },
				forced: true,
				popup: false,
				charlotte: true,
				filter(event, player) {
					var evt = event.getParent();
					return evt.skill == "juesheng" && evt.player == player;
				},
				async content(event, trigger, player) {
					const target = trigger.getParent().target;
					trigger.num = Math.max(target.getAllHistory("useCard", evt => evt.card.name === "sha").length, 1);
					target.addTempSkills("juesheng", { player: "phaseAfter" });
				},
			},
		},
	},
	//田之间
	saodi: {
		audio: 2,
		trigger: { player: "useCardToPlayer" },
		filter(event, player) {
			const { target } = event;
			if (event.targets.length != 1 || target == player || [player, target].some(i => i.hasSkill("undist")) || !target.isIn()) {
				return false;
			}
			if (event.card.name != "sha" && get.type(event.card) != "trick") {
				return false;
			}
			const [left, right, left2, right2] = get.info("saodi").getTargets(player, target);
			return (target == left2 && left.some(i => lib.filter.targetEnabled2(event.card, player, i))) || (target == right2 && right.some(i => lib.filter.targetEnabled2(event.card, player, i)));
		},
		getTargets(source, target) {
			let left = [],
				right = [],
				left2 = source,
				right2 = source;
			while (left2 != target && right2 != target) {
				left2 = left2.getPrevious();
				right2 = right2.getNext();
				if (left2 != target) {
					left.push(left2);
				}
				if (right2 != target) {
					right.push(right2);
				}
			}
			return [left, right, left2, right2];
		},
		aiJudge(card, player, target, bool) {
			let left3 = false,
				right3 = false;
			let eff_left = 0,
				eff_right = 0;
			const [left, right, left2, right2] = get.info("saodi").getTargets(player, target);
			if (target == left2) {
				for (const i of left) {
					if (lib.filter.targetEnabled2(card, player, i)) {
						left3 = true;
						eff_left += get.effect(i, card, player, player);
					}
				}
			}
			if (target == right2) {
				for (const i of right) {
					if (lib.filter.targetEnabled2(card, player, i)) {
						right3 = true;
						eff_right += get.effect(i, card, player, player);
					}
				}
			}
			if (left3 && right3) {
				if (!bool) {
					return Math.max(eff_left, eff_right);
				}
				if (eff_left > Math.max(0, eff_right)) {
					return "↖顺时针";
				}
				if (eff_right > Math.max(0, eff_left)) {
					return "逆时针↗";
				}
				return "cancel2";
			} else if (left3) {
				if (bool) {
					return eff_left > 0 ? "↖顺时针" : "cancel2";
				}
				return eff_left;
			} else if (right3) {
				if (bool) {
					return eff_right > 0 ? "逆时针↗" : "cancel2";
				}
				return eff_right;
			} else {
				return bool ? "cancel2" : 0;
			}
		},
		async cost(event, trigger, player) {
			const choices = [];
			const { skill } = event,
				{ target, card } = trigger;
			const [left, right, left2, right2] = get.info(skill).getTargets(player, target);
			if (target == left2 && left.some(i => lib.filter.targetEnabled2(card, player, i))) {
				choices.push("↖顺时针");
			}
			if (target == right2 && right.some(i => lib.filter.targetEnabled2(card, player, i))) {
				choices.push("逆时针↗");
			}
			choices.push("cancel2");
			const { control } = await player
				.chooseControl(choices)
				.set("prompt", get.prompt(skill))
				.set("prompt2", `令自己和${get.translation(target)}某个方向之间的所有角色均成为${get.translation(card)}的目标`)
				.set("choices", choices)
				.set("ai", () => {
					const evt = get.event().getTrigger();
					return lib.skill.saodi.aiJudge(evt.card, evt.player, evt.target, true);
				})
				.forResult();
			if (control === "cancel2") {
				return;
			}
			const targets = [];
			game.log(player, "选择了", "#g" + control);
			if (control == "↖顺时针") {
				var current = player.getPrevious();
				while (current != target) {
					if (lib.filter.targetEnabled2(card, player, current)) {
						targets.push(current);
					}
					current = current.getPrevious();
				}
			} else {
				var current = player.getNext();
				while (current != target) {
					if (lib.filter.targetEnabled2(card, player, current)) {
						targets.push(current);
					}
					current = current.getNext();
				}
			}
			event.result = {
				bool: true,
				targets: targets,
			};
		},
		async content(event, trigger, player) {
			if (!event.isMine() && !event.isOnline()) {
				await game.delayx();
			}
			trigger.targets.addArray(event.targets);
		},
		ai: {
			effect: {
				player_use(card, player, target) {
					if (!target || player._saodi_judging || ui.selected.targets.length || player == target || target.hasSkill("undist")) {
						return;
					}
					if (typeof card != "object" || (card.name != "sha" && get.type(card) != "trick")) {
						return false;
					}
					player._saodi_judging = true;
					var effect = lib.skill.saodi.aiJudge(card, player, target);
					delete player._saodi_judging;
					if (effect > 0) {
						return [1, effect / Math.max(0.01, get.attitude(player, player))];
					}
				},
			},
		},
	},
	zhuitao: {
		audio: 2,
		mod: {
			globalFrom(player, target, distance) {
				if (player.getStorage("zhuitao").includes(target)) {
					return distance - 1;
				}
			},
		},
		locked: false,
		trigger: {
			player: "phaseZhunbeiBegin",
			source: "damageSource",
		},
		filter(event, player) {
			const storage = player.getStorage("zhuitao");
			if (event.name == "damage") {
				return storage.includes(event.player);
			}
			return game.hasPlayer(current => current != player && !storage.includes(current));
		},
		async cost(event, trigger, player) {
			if (trigger.name == "damage") {
				event.result = {
					bool: true,
					targets: [trigger.player],
				};
			} else {
				event.result = await player
					.chooseTarget(get.prompt(event.skill), "令自己至一名其他角色的距离-1", (card, player, target) => {
						return target != player && !player.getStorage("zhuitao").includes(target);
					})
					.set("ai", target => {
						const player = get.player();
						const att = get.attitude(player, target);
						if (att < 0 && get.distance(player, target) == 2) {
							return 100;
						}
						return get.distance(player, target) * (1 - get.sgn(att) / 3);
					})
					.forResult();
			}
		},
		async content(event, trigger, player) {
			if (trigger.name == "damage") {
				player.unmarkAuto(event.name, [trigger.player]);
			} else {
				player.markAuto(event.name, event.targets[0]);
				await game.delayx();
			}
		},
		onremove: true,
		intro: {
			content: "至$的距离-1",
			onunmark: true,
		},
	},
	//生鱼片
	
	
	//朱灵
	
	//吾彦
	lanjiang: {
		audio: 2,
		audioname2: { heqi: "lanjiang_heqi" },
		trigger: { player: "phaseJieshuBegin" },
		logTarget(event, player) {
			return game.filterPlayer(current => current.countCards("h") >= player.countCards("h")).sortBySeat();
		},
		async content(event, trigger, player) {
			for (const target of event.targets) {
				if (!target.isIn()) {
					continue;
				}
				const result = await target
					.chooseBool(`是否令${player == target ? "自己" : get.translation(player)}摸一张牌？`)
					.set("choice", get.attitude(target, player) > 0)
					.forResult();
				if (result?.bool) {
					target.line(player);
					if (player !== target && (get.mode() !== "identity" || target.identity !== "nei")) {
						target.addExpose(0.15);
					}
					await player.draw();
				}
			}
			const result = await player
				.chooseTarget("是否对一名手牌数等于自己的目标角色造成1点伤害？", (card, player, target) => {
					return get.event().getParent().targets.includes(target) && target.countCards("h") == player.countCards("h");
				})
				.set("ai", target => {
					const player = get.player();
					return get.damageEffect(target, player, player);
				})
				.forResult();
			if (!result?.targets?.length) {
				return;
			}
			const [target] = result.targets;
			player.line(target, "green");
			if (get.mode() !== "identity" || player.identity !== "nei") {
				player.addExpose(0.15);
			}
			await target.damage();
			if (event.targets.some(target => target.isIn() && target.countCards("h") < player.countCards("h"))) {
				const result = await player
					.chooseTarget(
						"请选择一名手牌数小于自己的目标角色，令其摸一张牌",
						(card, player, target) => {
							return get.event().getParent().targets.includes(target) && target.countCards("h") < player.countCards("h");
						},
						true
					)
					.set("ai", target => {
						const player = get.player();
						return get.effect(target, { name: "draw" }, player, player);
					})
					.forResult();
				if (!result?.targets?.length) {
					return;
				}
				const [target] = result.targets;
				player.line(target);
				if (player !== target && (get.mode() !== "identity" || player.identity !== "nei")) {
					player.addExpose(0.1);
				}
				await target.draw();
			}
		},
	},
	//新SP张郃
	spolzhouxuan: {
		audio: 2,
		trigger: { player: ["phaseDiscardBegin", "useCard", "phaseUseEnd"] },
		filter(event, player) {
			if (event.name == "phaseDiscard") {
				return player.countCards("h") && player.getExpansions("spolzhouxuan").length < 5;
			}
			return player.countExpansions("spolzhouxuan");
		},
		preHidden: true,
		async cost(event, trigger, player) {
			if (trigger.name != "phaseDiscard") {
				event.result = { bool: true };
			} else {
				event.result = await player
					.chooseCard("h", get.prompt(event.skill), [1, 5 - player.countExpansions(event.skill)], `将至多${get.cnNumber(5 - player.countExpansions(event.skill))}张手牌置于武将牌上`)
					.set("allowChooseAll", true)
					.set("ai", card => {
						const player = get.player();
						if (ui.selected.cards.length >= player.needsToDiscard()) {
							return 6 - get.value(card);
						}
						return 100 - get.useful(card);
					})
					.setHiddenSkill(event.skill)
					.forResult();
			}
		},
		async content(event, trigger, player) {
			if (trigger.name == "phaseDiscard") {
				const next = player.addToExpansion(event.cards, player, "give");
				next.gaintag.add(event.name);
				await next;
			} else if (trigger.name == "useCard") {
				await player.loseToDiscardpile(player.getExpansions(event.name).randomGet());
				let num = 1;
				if (!player.isMaxHandcard(true)) {
					num += player.countExpansions(event.name);
				}
				await player.draw(num);
			} else {
				await player.loseToDiscardpile(player.getExpansions(event.name));
			}
		},
		marktext: "旋",
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		onremove(player, skill) {
			const cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
	},
	//董昭
	
	
	//冯方女
	
	
	zhuangshu_basic: {
		audio: true,
		equipSkill: true,
		trigger: { player: "damageBegin4" },
		filter(event, player) {
			const equip = player.getEquip("zhuangshu_basic");
			return (
				event.num <=
				player.countCards("he", card => {
					if (_status.connectMode) {
						return true;
					}
					return card != equip && lib.filter.cardDiscardable(card, player);
				})
			);
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseToDiscard("he", trigger.num, get.prompt(event.skill), `弃置${get.cnNumber(trigger.num)}张牌并防止伤害`, (card, player) => {
					return card != player.getEquip("zhuangshu_basic");
				})
				.set("ai", card => {
					const player = get.player();
					const targets = game.filterPlayer(current => get.attitude(player, current) > 0 && current.hasSkill("chuiti") && !current.storage.counttrigger?.chuiti);
					if (targets.length && !ui.selected.cards.length) {
						return (
							4 +
							Math.sign(
								game.countPlayer(current => {
									if (!targets.includes(current)) {
										return 0;
									}
									return current.getUseValue(card);
								})
							) -
							get.value(card, player)
						);
					}
					return 6 - get.value(card, player);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			trigger.cancel();
		},
	},
	zhuangshu_trick: {
		audio: true,
		trigger: { player: ["phaseJudgeBefore"] },
		equipSkill: true,
		async cost(event, trigger, player) {
			const { control } = await player
				.chooseControl("判定阶段", "弃牌阶段", "cancel2")
				.set("prompt", get.prompt(event.skill))
				.set("prompt2", "跳过本回合的判定阶段或弃牌阶段")
				.set("ai", () => {
					const player = get.player();
					if (
						player.hasCard(card => {
							return (
								get.effect(
									player,
									{
										name: card.viewAs || card.name,
										cards: [card],
									},
									player,
									player
								) < 0
							);
						}, "j")
					) {
						return "判定阶段";
					}
					return "弃牌阶段";
				})
				.forResult();
			event.result = {
				bool: control != "cancel2",
				cost_data: control,
			};
		},
		async content(event, trigger, player) {
			if (event.cost_data == "判定阶段") {
				trigger.cancel();
				game.log(player, "跳过了", "#y判定阶段");
			} else {
				player.skip("phaseDiscard");
				game.log(player, "跳过了", "#g弃牌阶段");
			}
		},
	},
	zhuangshu_equip: {
		audio: true,
		trigger: { player: "phaseUseEnd" },
		forced: true,
		equipSkill: true,
		filter(event, player) {
			return player.countCards("h") < Math.min(5, player.getHandcardLimit());
		},
		async content(event, trigger, player) {
			player.drawTo(Math.min(5, player.getHandcardLimit()));
		},
	},
	//杨仪
	
	
	//左棻
	zhaosong: {
		audio: 2,
		trigger: { global: "phaseDrawAfter" },
		logTarget: "player",
		filter(event, player) {
			if (player == event.player || !event.player.countCards("h")) {
				return false;
			}
			return !["basic", "trick", "equip"].some(mark => event.player.hasMark("zhaosong_" + mark));
		},
		prompt2: "令其交给你一张手牌，并根据类型获得对应的标记",
		check(event, player) {
			return get.attitude(player, event.player) > 0;
		},
		async content(event, trigger, player) {
			const { player: target } = trigger;
			if (!target.countCards("h")) {
				return;
			}
			const { cards } = await target.chooseToGive(player, "h", true, `${get.translation(player)}发动了【诏颂】；请交给其一张手牌`).forResult();
			if (!cards?.length) {
				return;
			}
			const mark = event.name + "_" + get.type2(cards[0], target);
			if (lib.skill[mark]) {
				target.addSkill(mark);
				target.addMark(mark);
			}
		},
		subSkill: {
			basic: {
				marktext: "颂",
				intro: {
					name: "诏颂(颂)",
					name2: "颂",
					content: "当你使用【杀】选择唯一目标时，你可移去“颂”，并为此【杀】增加至多两个目标。",
				},
				trigger: { player: "useCard2" },
				charlotte: true,
				onremove: true,
				filter(event, player) {
					return player.hasMark("zhaosong_basic") && event.card.name == "sha" && event.targets.length == 1 && game.hasPlayer(current => current != player && current != event.targets[0] && lib.filter.targetEnabled2(event.card, player, current));
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget([1, 2], "是否弃置“颂”标记？", `为${get.translation(trigger.card)}增加至多两个目标`, (card, player, target) => {
							const evt = get.event().getTrigger();
							return target != player && target != evt.targets[0] && lib.filter.targetEnabled2(evt.card, player, target) && lib.filter.targetInRange(evt.card, player, target);
						})
						.set("ai", target => {
							const evt = get.event().getTrigger();
							return get.effect(target, evt.card, evt.player, evt.player);
						})
						.forResult();
				},
				async content(event, trigger, player) {
					if (player != event.player && !player.isOnline()) {
						await game.delayx();
					}
					player.removeMark(event.name, 1);
					player.removeSkill(event.name);
					trigger.targets.addArray(event.targets);
				},
			},
			trick: {
				marktext: "诔",
				intro: {
					name: "诏颂(诔)",
					name2: "诔",
					content: "当你进入濒死状态时，你可移去“诔”，然后将体力回复至1点并摸一张牌。",
				},
				trigger: { player: "dying" },
				prompt: "是否弃置“诔”标记？",
				prompt2: "回复体力至1点并摸一张牌。",
				charlotte: true,
				onremove: true,
				filter(event, player) {
					return player.hasMark("zhaosong_trick") && player.hp < 1;
				},
				check(event, player) {
					if (player.countCards("hs", card => player.canSaveCard(card, player)) >= 1 - player.hp) {
						return false;
					}
					return true;
				},
				async content(event, trigger, player) {
					player.removeMark(event.name, 1);
					player.removeSkill(event.name);
					await player.recoverTo(1);
					await player.draw();
				},
			},
			equip: {
				marktext: "赋",
				intro: {
					name: "诏颂(赋)",
					name2: "赋",
					content: "出牌阶段开始时，你可移去“赋”并弃置一名角色区域内的至多两张牌。",
				},
				trigger: { player: "phaseUseBegin" },
				charlotte: true,
				onremove: true,
				filter(event, player) {
					return player.hasMark("zhaosong_equip") && game.hasPlayer(current => current.countDiscardableCards(player, "hej"));
				},
				async cost(event, trigger, player) {
					event.result = await player
						.chooseTarget("是否弃置“赋”标记？", "弃置一名角色区域内的至多两张牌", (card, player, target) => {
							return target.countDiscardableCards(player, "hej");
						})
						.set("ai", target => {
							const player = get.player(),
								att = get.attitude(player, target) > 0 ? 2 : 1;
							return get.effect(target, { name: "guohe_copy" }, player, player) * att;
						})
						.forResult();
				},
				async content(event, trigger, player) {
					const {
						targets: [target],
					} = event;
					player.removeMark(event.name, 1);
					player.removeSkill(event.name);
					if (target.countDiscardableCards(player, "hej")) {
						await player.discardPlayerCard(target, true, "hej", [1, 2]);
					}
				},
			},
		},
	},
	lisi: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			if (player == _status.currentPhase || !event.cards.someInD()) {
				return false;
			}
			return game.hasPlayer(current => current != player && current.countCards("h") <= player.countCards("h"));
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.skill), `将${get.translation(trigger.cards.filterInD())}交给一名手牌数不大于你的其他角色`, (card, player, target) => {
					return target != player && target.countCards("h") <= player.countCards("h");
				})
				.set("ai", target => {
					const { player, cards } = get.event();
					let att = get.attitude(player, target),
						name = cards[0].name;
					if (att < 3) {
						return 0;
					}
					if (target.hasJudge("lebu")) {
						att /= 5;
					}
					if (name === "sha" && target.hasSha()) {
						att /= 5;
					}
					if (name === "wuxie" && target.needsToDiscard(cards)) {
						att /= 5;
					}
					return att / (1 + get.distance(player, target, "absolute"));
				})
				.set("cards", trigger.cards)
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].gain(trigger.cards.filterInD(), "gain2");
		},
	},
	//王荣
	
	
	
	//邓芝
	
	
	//卞夫人
	
	
	//杜袭
	quxi: {
		audio: 2,
		trigger: { player: "phaseUseEnd" },
		direct: true,
		limited: true,
		skillAnimation: true,
		animationColor: "water",
		filter(event, player) {
			if (player.isTurnedOver()) {
				return false;
			}
			var list = game.filterPlayer(target => target != player && !target.hasMark("quxi_gain") && !target.hasMark("quxi_lose"));
			if (list.length < 2) {
				return false;
			}
			var nf = list[0].countCards("h");
			for (var i = 1; i < list.length; i++) {
				if (list[i].countCards("h") != nf) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(2, get.prompt("quxi"), "选择两名手牌数不同的其他角色。你将翻至背面，令这两名角色中手牌数较少的角色获得另一名角色的一张牌并获得一枚“丰”，另一名角色获得一枚“歉”。", function (card, player, target) {
					if (player == target || target.hasMark("quxi_gain") || target.hasMark("quxi_lose")) {
						return false;
					}
					if (!ui.selected.targets.length) {
						return true;
					}
					return target.countCards("h") != ui.selected.targets[0].countCards("h");
				})
				.set("complexTarget", true)
				.set("ai", function (target) {
					if (!ui.selected.targets.length) {
						var player = _status.event.player,
							hs = target.countCards("h");
						if (
							game.hasPlayer(function (current) {
								return current != player && current != target && current.countCards("h") > hs && !current.hasMark("quxi_gain") && !current.hasMark("quxi_lose");
							})
						) {
							return get.attitude(player, target) / Math.sqrt(1 + target.countCards("h"));
						}
						return 0;
					}
					if (target.countCards("h") > ui.selected.targets[0].countCards("h")) {
						return -get.attitude(_status.event.player, target);
					}
					return 0;
				})
				.forResult();
			if (result.bool) {
				player.logSkill("quxi", result.targets);
				player.awakenSkill(event.name);
				player.skip("phaseDiscard");
				if (result.targets[0].countCards("h") > result.targets[1].countCards("h")) {
					result.targets.reverse();
				}
				event.gainner = result.targets[0];
				event.giver = result.targets[1];
				await player.turnOver();
			} else {
				event.finish();
				return;
			}
			await event.gainner.gainPlayerCard(event.giver, true, "he");
			player.addSkill("quxi_effect");
			event.gainner.addMark("quxi_gain", 1);
			event.giver.addMark("quxi_lose", 1);
		},
		subSkill: {
			effect: {
				global: "quxi_gainlose",
				trigger: { global: ["roundStart", "die"] },
				charlotte: true,
				direct: true,
				filter(event, player) {
					if (event.name == "die") {
						return event.player.countMark("quxi_gain") > 0 || event.player.countMark("quxi_lose") > 0;
					}
					return game.hasPlayer(function (target) {
						return target != player && (target.countMark("quxi_gain") > 0 || target.countMark("quxi_lose") > 0);
					});
				},
				async content(event, trigger, player) {
					if (trigger.name == "die") {
						const gain = trigger.player.countMark("quxi_gain"),
							lose = trigger.player.countMark("quxi_lose");
						const result = await player
							.chooseTarget("是否令一名角色获得" + get.translation(trigger.player) + "的“" + (gain && lose ? "丰”和“歉" : gain ? "丰" : "歉") + "”标记？", function (card, player, target) {
								return !target.hasMark("quxi_gain") && !target.hasMark("quxi_lose");
							})
							.set("goon", gain - lose)
							.set("ai", function (target) {
								var evt = _status.event;
								return evt.goon * get.attitude(evt.player, target);
							})
							.forResult();
						if (result.bool) {
							const targets = result.targets;
							if (targets.length < 2) {
								targets.unshift(trigger.player);
							}
							player.logSkill("quxi_effect", targets, false);
							player.line2(targets);
							const gain2 = targets[0].countMark("quxi_gain"),
								lose2 = targets[0].countMark("quxi_lose");
							if (gain2) {
								targets[0].removeMark("quxi_gain", gain2);
								targets[1].addMark("quxi_gain", gain2);
							}
							if (lose2) {
								targets[0].removeMark("quxi_lose", lose2);
								targets[1].addMark("quxi_lose", lose2);
							}
							await game.delayx();
							event.finish();
							return;
						}
					}
					if (
						game.hasPlayer(function (target) {
							return target.countMark("quxi_gain") > 0;
						})
					) {
						const result2 = await player
							.chooseTarget(2, "是否转移“丰”标记？", function (card, player, target) {
								if (ui.selected.targets.length) {
									return !target.hasMark("quxi_gain") && !target.hasMark("quxi_lose");
								}
								return target.countMark("quxi_gain") > 0;
							})
							.set("complexTarget", true)
							.set("complexSelect", true)
							.set("targetprompt", ["移走标记", "获得标记"])
							.set("ai", function (target) {
								var player = _status.event.player;
								if (!ui.selected.targets.length) {
									return -get.attitude(player, target);
								}
								return get.attitude(player, target);
							})
							.forResult();
						if (result2.bool) {
							const targets = result2.targets;
							player.logSkill("quxi_effect", targets, false);
							player.line2(targets);
							const gain = targets[0].countMark("quxi_gain");
							if (gain) {
								targets[0].removeMark("quxi_gain", gain);
								targets[1].addMark("quxi_gain", gain);
							}
							await game.delayx();
						}
					}
					if (
						game.hasPlayer(function (target) {
							return target.countMark("quxi_lose") > 0;
						})
					) {
						const result3 = await player
							.chooseTarget(2, "是否转移“歉”标记？", function (card, player, target) {
								if (ui.selected.targets.length) {
									return !target.hasMark("quxi_gain") && !target.hasMark("quxi_lose");
								}
								return target.countMark("quxi_lose") > 0;
							})
							.set("complexTarget", true)
							.set("complexSelect", true)
							.set("targetprompt", ["移走标记", "获得标记"])
							.set("ai", function (target) {
								var player = _status.event.player;
								if (!ui.selected.targets.length) {
									return get.attitude(player, target);
								}
								return -get.attitude(player, target);
							})
							.forResult();
						if (result3.bool) {
							const targets = result3.targets;
							player.logSkill("quxi_effect", targets, false);
							player.line2(targets);
							const gain = targets[0].countMark("quxi_lose");
							if (gain) {
								targets[0].removeMark("quxi_lose", gain);
								targets[1].addMark("quxi_lose", gain);
							}
							await game.delayx();
						}
					} else {
						event.finish();
					}
				},
			},
			gainlose: {
				trigger: { player: "phaseDrawBegin" },
				forced: true,
				filter(event, player) {
					if (event.numFixed) {
						return false;
					}
					return player.countMark("quxi_gain") - player.countMark("quxi_lose") != 0;
				},
				async content(event, trigger, player) {
					trigger.num += player.countMark("quxi_gain") - player.countMark("quxi_lose");
				},
			},
			gain: {
				marktext: "丰",
				intro: {
					name: "驱徙(丰)",
					name2: "丰",
					content: "mark",
				},
			},
			lose: {
				marktext: "歉",
				intro: {
					name: "驱徙(歉)",
					name2: "歉",
					content: "mark",
				},
			},
		},
	},
	bixiong: {
		audio: 2,
		trigger: {
			player: "loseAfter",
			global: "loseAsyncAfter",
		},
		forced: true,
		filter(event, player) {
			if (event.type != "discard" || event.getlx === false || event.getParent("phaseDiscard").player != player) {
				return false;
			}
			var evt = event.getl(player);
			return evt && evt.hs && evt.hs.length > 0;
		},
		async content(event, trigger, player) {
			const cards = [];
			const hs = trigger.getl(player).hs;
			for (const i of hs) {
				cards.add(get.suit(i, player));
			}
			player.addTempSkill("bixiong2", { player: "phaseBegin" });
			player.markAuto("bixiong2", cards);
		},
	},
	bixiong2: {
		onremove: true,
		mod: {
			targetEnabled(card, player, target) {
				if (player !== target && target.getStorage("bixiong2").includes(get.suit(card))) {
					return false;
				}
			},
		},
		intro: { content: "不能成为其他角色$牌的目标" },
	},
	//高干
	juguan: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return (
				event.filterCard(
					{
						name: "sha",
					},
					player,
					event
				) ||
				event.filterCard(
					{
						name: "juedou",
					},
					player,
					event
				)
			);
		},
		chooseButton: {
			dialog() {
				return ui.create.dialog("拒关", [["sha", "juedou"], "vcard"]);
			},
			filter(button, player) {
				var evt = _status.event.getParent();
				return evt.filterCard(
					{
						name: button.link[2],
					},
					player,
					evt
				);
			},
			check(button) {
				return (
					_status.event.player.getUseValue({
						name: button.link[2],
					}) * (button.link[2] == "juedou" ? 3 : 1)
				);
			},
			backup(links) {
				return {
					audio: "juguan",
					viewAs: { name: links[0][2] },
					filterCard: true,
					check(card) {
						return 6 - get.value(card);
					},
					position: "hs",
					onuse(result, player) {
						player.addTempSkill("juguan_effect");
					},
				};
			},
			prompt(links) {
				return "将一张手牌当做" + get.translation(links[0][2]) + "使用";
			},
		},
		ai: {
			order(item, player) {
				return Math.max(get.order({ name: "sha" }), get.order({ name: "juedou" })) + 0.2;
			},
			result: { player: 1 },
		},
		subSkill: {
			effect: {
				trigger: { global: "damage" },
				forced: true,
				charlotte: true,
				firstDo: true,
				silent: true,
				popup: false,
				filter(event, player) {
					var evt = event.getParent("useCard");
					return event.card && evt && event.card == evt.card && evt.skill == "juguan_backup" && evt.player == player;
				},
				async content(event, trigger, player) {
					player.addSkill("juguan_draw");
					player.markAuto("juguan_draw", [trigger.player]);
				},
			},
			draw: {
				audio: "juguan",
				trigger: { player: "phaseDrawBegin" },
				forced: true,
				charlotte: true,
				onremove: true,
				async content(event, trigger, player) {
					player.removeSkill("juguan_draw");
					if (!trigger.numFixed) {
						trigger.num += 2;
					}
				},
				group: "juguan_clear",
				intro: {
					content: "若没有受到$的伤害，则下个摸牌阶段多摸两张牌",
				},
			},
			clear: {
				trigger: { player: "damage" },
				forced: true,
				charlotte: true,
				firstDo: true,
				silent: true,
				popup: false,
				filter(event, player) {
					return player.storage.juguan_draw && player.storage.juguan_draw.includes(event.source);
				},
				async content(event, trigger, player) {
					player.unmarkAuto("juguan_draw", [trigger.source]);
					if (!player.storage.juguan_draw || !player.storage.juguan_draw.length) {
						player.removeSkill("juguan_draw");
					}
				},
			},
		},
	},
	//OL鲍三娘
	
	olwuniang2: {
		onremove: true,
		charlotte: true,
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + player.countMark("olwuniang2");
				}
			},
		},
	},
	
	olzhennan: {
		audio: "xinfu_zhennan",
		enable: "phaseUse",
		usable: 1,
		viewAs: { name: "nanman" },
		filterCard: true,
		selectCard() {
			if (ui.selected.targets.length) {
				return [ui.selected.targets.length, Math.min(ui.selected.targets.length + 1, game.players.length - 1)];
			}
			return [1, Infinity];
		},
		check(card) {
			var player = _status.event.player;
			if (
				game.countPlayer(function (current) {
					return current != player && player.canUse("nanman", current) && get.effect(current, { name: "nanman" }, player, player) > 0;
				}) <= ui.selected.cards.length
			) {
				return 0;
			}
			return 6 - get.value(card);
		},
		selectTarget() {
			return ui.selected.cards.length;
		},
		allowChooseAll: true,
		ai: {
			order: 2,
		},
		group: "olzhennan2",
	},
	olzhennan2: {
		trigger: { target: "useCardToBefore" },
		forced: true,
		locked: false,
		audio: "olzhennan",
		sourceSkill: "olzhennan",
		filter(event, player) {
			return event.card.name == "nanman";
		},
		async content(event, trigger, player) {
			trigger.cancel();
		},
	},
	//黄承彦
	
	
	//黄祖
	
	wangong2: {
		trigger: { player: "useCard1" },
		forced: true,
		popup: false,
		firstDo: true,
		charlotte: true,
		sourceSkill: "wangong",
		async content(event, trigger, player) {
			player.removeSkill("wangong2");
			if (trigger.card.name === "sha") {
				trigger.baseDamage++;
			}
		},
		mod: {
			cardUsable(card) {
				if (card.name == "sha") {
					return Infinity;
				}
			},
			targetInRange(card) {
				if (card.name == "sha") {
					return true;
				}
			},
		},
		mark: true,
		intro: {
			content: "使用【杀】无距离和次数限制且伤害+1",
		},
	},
	//潘淑
	
	
	//宗预
	zyqiao: {
		audio: 2,
		trigger: { target: "useCardToTargeted" },
		logTarget: "player",
		usable: 2,
		preHidden: true,
		filter(event, player) {
			var source = event.player;
			if (source == player) {
				return false;
			}
			if (get.mode() == "guozhan" && source.isFriendOf(player)) {
				return false;
			}
			return source.countDiscardableCards(player, "he") > 0;
		},
		check(event, player) {
			var target = event.player;
			if (get.attitude(player, target) >= 0) {
				return false;
			}
			if (
				!player.countCards("he", function (card) {
					return lib.filter.cardDiscardable(card, player, "zyqiao");
				})
			) {
				return true;
			}
			if (player.countCards("he", card => get.value(card, player) < 5)) {
				return true;
			}
			if (target.countCards("he", card => get.value(card, target) > 6) && player.countCards("he", card => get.value(card, player) < 7)) {
				return true;
			}
			return false;
		},
		async content(event, trigger, player) {
			await player.discardPlayerCard(trigger.player, true, "he");
			if (
				player.countCards("he", function (card) {
					return lib.filter.cardDiscardable(card, player, "zyqiao");
				})
			) {
				await player.chooseToDiscard("he", true);
			}
		},
	},
	chengshang: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		filter(event, player) {
			if (!lib.suit.includes(get.suit(event.card, false)) || typeof get.number(event.card) != "number") {
				return false;
			}
			if (
				player.getHistory("sourceDamage", function (evt) {
					return evt.card == event.card;
				}).length
			) {
				return false;
			}
			var phsu = event.getParent("phaseUse");
			if (!phsu || phsu.player != player) {
				return false;
			}
			if (
				player.getHistory("gain", function (evt) {
					return evt.getParent().name == "chengshang" && phsu === evt.getParent("phaseUse");
				}).length
			) {
				return false;
			}
			for (var i of event.targets) {
				if (i != player && (get.mode() != "guozhan" || i.isEnemyOf(player))) {
					return true;
				}
			}
			return false;
		},
		preHidden: true,
		async content(event, trigger, player) {
			const suit = get.suit(trigger.card);
			const number = get.number(trigger.card);
			const cards = [];
			for (const card of ui.cardPile.childNodes) {
				if (card.suit === suit && card.number === number) {
					cards.push(card);
				}
			}
			if (cards.length) {
				player.gain({ cards, animate: "gain2" });
			}
		},
	},
	//新丁奉
	reduanbing: {
		audio: "duanbing",
		audioname2: { heqi: "duanbing_heqi" },
		trigger: { player: "useCard2" },
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			return game.hasPlayer(function (current) {
				return !event.targets.includes(current) && get.distance(player, current) <= 1 && player.canUse(event.card, current);
			});
		},
		direct: true,
		preHidden: ["reduanbing", "reduanbing_sha"],
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt(event.name), "为" + get.translation(trigger.card) + "增加一个目标", function (card, player, target) {
					return !_status.event.sourcex.includes(target) && get.distance(player, target) <= 1 && player.canUse(_status.event.card, target);
				})
				.set("sourcex", trigger.targets)
				.set("ai", function (target) {
					var player = _status.event.player;
					return get.effect(target, _status.event.card, player, player);
				})
				.set("card", trigger.card)
				.setHiddenSkill(event.name)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					await game.delayx();
				}
				event.target = result.targets[0];
			} else {
				event.finish();
				return;
			}
			player.logSkill(event.name, event.target);
			trigger.targets.push(event.target);
		},
		ai: {
			effect: {
				player_use(card, player, target, current, isLink) {
					if (!isLink && card.name == "sha") {
						if (player._reduanbingtmp) {
							return;
						}
						player._reduanbingtmp = true;
						if (get.effect(target, card, player, player) <= 0) {
							delete player._reduanbingtmp;
							return;
						}
						if (
							game.hasPlayer(function (current) {
								return current != target && get.distance(player, current) <= 1 && player.canUse(card, current) && get.effect(current, card, player, player) > 0;
							})
						) {
							delete player._reduanbingtmp;
							return [1, 1];
						}
						delete player._reduanbingtmp;
					}
				},
			},
		},
		group: "reduanbing_sha",
		subSkill: {
			sha: {
				audio: "duanbing",
				audioname: ["heqi"],
				trigger: { player: "useCardToPlayered" },
				forced: true,
				filter(event, player) {
					return event.card.name == "sha" && !event.getParent().directHit.includes(event.target) && get.distance(player, event.target) <= 1;
				},
				logTarget: "target",
				async content(event, trigger, player) {
					const id = trigger.target.playerid;
					const map = trigger.getParent().customArgs;
					if (!map[id]) {
						map[id] = {};
					}
					if (typeof map[id].shanRequired === "number") {
						map[id].shanRequired++;
					} else {
						map[id].shanRequired = 2;
					}
				},
				ai: {
					directHit_ai: true,
					skillTagFilter(player, tag, arg) {
						if (arg.card.name != "sha" || arg.target.countCards("h", "shan") > 1 || get.distance(player, arg.target) > 1) {
							return false;
						}
					},
				},
			},
		},
	},
	refenxun: {
		audio: "fenxun",
		enable: "phaseUse",
		usable: 1,
		position: "he",
		filterTarget(card, player, target) {
			return target != player;
		},
		async content(event, trigger, player) {
			const { targets } = event;
			player.markAuto("refenxun2", targets);
			player.addTempSkill("refenxun2");
		},
		ai: {
			order: 6.5,
			result: {
				player(player, target) {
					if (get.distance(player, target) <= 1) {
						return 0;
					}
					var hs = player.getCards("h", "shunshou");
					if (hs.length && player.canUse(hs[0], target, false)) {
						return 1;
					}
					var geteff = function (current) {
						return player.canUse("sha", current, false, true) && get.effect(current, { name: "sha" }, player, player) > 0;
					};
					if (player.hasSha() && geteff(target)) {
						var num = game.countPlayer(function (current) {
							return current != player && get.distance(player, current) <= 1 && geteff(current);
						});
						if (num == 0) {
							if (
								game.hasPlayer(function (current) {
									return player.canUse("sha", current) && geteff(current) && current != target;
								})
							) {
								return 1;
							}
						} else if (num == 1) {
							return 1;
						}
					}
					return 0;
				},
			},
		},
	},
	refenxun2: {
		audio: "fenxun",
		trigger: {
			player: "phaseJieshuBegin",
		},
		forced: true,
		charlotte: true,
		sourceSkill: "refenxun",
		filter(event, player) {
			return (
				player.getHistory("sourceDamage", function (evt) {
					return player.storage.refenxun2.includes(evt.player);
				}).length == 0 &&
				player.countCards("he", function (card) {
					return lib.filter.cardDiscardable(card, player, "refenxun2");
				}) > 0
			);
		},
		async content(event, trigger, player) {
			player.chooseToDiscard({ position: "he", forced: true });
		},
		onremove: true,
		intro: {
			content: "到$的距离视为1",
		},
		mod: {
			globalFrom(from, to) {
				if (from.storage.refenxun2.includes(to)) {
					return -Infinity;
				}
			},
		},
	},
	//蔡阳新技能
	zhuishe: {
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + 1;
				}
			},
		},
	},
	//新塌顿
	reluanzhan: {
		audio: "luanzhan",
		trigger: {
			player: "damageEnd",
			source: "damageSource",
		},
		forced: true,
		locked: false,
		async content(event, trigger, player) {
			player.addMark("reluanzhan", 1, false);
		},
		intro: { content: "mark" },
		ai: {
			notemp: true,
		},
		group: ["reluanzhan_add", "reluanzhan_remove"],
	},
	reluanzhan_add: {
		trigger: { player: "useCard2" },
		direct: true,
		sourceSkill: "reluanzhan",
		filter(event, player) {
			if ((event.card.name != "sha" && (get.color(event.card) != "black" || get.type(event.card) != "trick")) || !player.countMark("reluanzhan")) {
				return false;
			}
			var info = get.info(event.card);
			if (info.allowMultiple == false) {
				return false;
			}
			if (event.targets && !info.multitarget) {
				if (
					game.hasPlayer(function (current) {
						return !event.targets.includes(current) && lib.filter.targetEnabled2(event.card, player, current) && lib.filter.targetInRange(event.card, player, current);
					})
				) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const num = player.countMark("reluanzhan");
			const prompt2 = "为" + get.translation(trigger.card) + "增加至多" + get.cnNumber(num) + "个目标";
			const result = await player
				.chooseTarget(
					get.prompt("reluanzhan"),
					function (card, player, target) {
						if (_status.event.targets.includes(target)) {
							return false;
						}
						var player = _status.event.player;
						return lib.filter.targetEnabled2(_status.event.card, player, target) && lib.filter.targetInRange(_status.event.card, player, target);
					},
					[1, num]
				)
				.set("prompt2", prompt2)
				.set("ai", function (target) {
					var trigger = _status.event.getTrigger();
					var player = _status.event.player;
					return get.effect(target, trigger.card, player, player);
				})
				.set("card", trigger.card)
				.set("targets", trigger.targets)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					await game.delayx();
				}
				event.targets = result.targets;
			} else {
				event.finish();
				return;
			}
			if (event.targets) {
				player.logSkill("reluanzhan", event.targets);
				trigger.targets.addArray(event.targets);
			}
		},
	},
	reluanzhan_remove: {
		audio: "luanzhan",
		trigger: { player: "useCardToPlayered" },
		forced: true,
		locked: false,
		sourceSkill: "reluanzhan",
		filter(event, player) {
			if (!event.isFirstTarget || (event.card.name != "sha" && (get.color(event.card) != "black" || get.type(event.card) != "trick")) || !player.countMark("reluanzhan")) {
				return false;
			}
			var info = get.info(event.card);
			if (info.allowMultiple == false || info.multitarget) {
				return false;
			}
			return event.targets.length < player.countMark("reluanzhan");
		},
		async content(event, trigger, player) {
			player.removeMark("reluanzhan", Math.ceil(player.countMark("reluanzhan") / 2));
		},
	},
	//卧龙凤雏双头祈福
	youlong: {
		enable: "chooseToUse",
		audio: 2,
		audioname: ["key_sakuya"],
		zhuanhuanji: true,
		marktext: "☯",
		mark: true,
		intro: {
			content(storage, player) {
				return `每轮限一次，你可以废除你的一个装备栏，视为使用一张未以此法使用过的${storage ? "基本" : "普通锦囊"}牌。`;
			},
		},
		init(player) {
			player.storage.youlong = false;
			if (!player.storage.youlong2) {
				player.storage.youlong2 = [];
			}
		},
		hiddenCard(player, name) {
			if (!player.hasEnabledSlot()) {
				return false;
			}
			if (get.inpileVCardList().some(info => info[2] === name && player.getStorage("youlong2").some(item => item.name === info[2] && item.nature === info[3]))) {
				return false;
			}
			if (player.getStorage("youlong_used").includes(player.storage.youlong || false)) {
				return false;
			}
			const type = get.type(name);
			if (player.storage.youlong) {
				return type == "basic";
			}
			return type == "trick";
		},
		filter(event, player) {
			if (!player.hasEnabledSlot()) {
				return false;
			}
			if (player.getStorage("youlong_used").includes(player.storage.youlong || false)) {
				return false;
			}
			const type = player.storage.youlong ? "basic" : "trick";
			return get.inpileVCardList(info => {
				if (info[0] != type) {
					return false;
				}
				if (player.getStorage("youlong2").some(item => item.name === info[2] && item.nature === info[3])) {
					return false;
				}
				return event.filterCard({ name: info[2], nature: info[3], isCard: true }, player, event);
			}).length;
		},
		chooseButton: {
			dialog(event, player) {
				const dialog = ui.create.dialog("游龙", "hidden");
				const equips = [];
				for (let i = 1; i < 6; i++) {
					if (!player.hasEnabledSlot(i)) {
						continue;
					}
					equips.push([i, get.translation("equip" + i)]);
				}
				if (equips.length > 0) {
					dialog.add([equips, "tdnodes"]);
				}
				const type = player.storage.youlong ? "basic" : "trick";
				const list = get.inpileVCardList(info => {
					if (info[0] != type) {
						return false;
					}
					if (player.getStorage("youlong2").some(item => item.name === info[2] && item.nature === info[3])) {
						return false;
					}
					return event.filterCard({ name: info[2], nature: info[3], isCard: true }, player, event);
				});
				dialog.add([list, "vcard"]);
				return dialog;
			},
			filter(button) {
				if (ui.selected.buttons.length && typeof button.link == typeof ui.selected.buttons[0].link) {
					return false;
				}
				return true;
			},
			select: 2,
			check(button) {
				const player = get.player();
				if (typeof button.link == "number") {
					const card = player.getEquip(button.link);
					if (card) {
						const val = get.value(card);
						if (val > 0) {
							return 0;
						}
						return 5 - val;
					}
					switch (button.link) {
						case 3:
							return 4.5;
						case 4:
							return 4.4;
						case 5:
							return 4.3;
						case 2:
							return (3 - player.hp) * 1.5;
						case 1: {
							if (
								game.hasPlayer(current => {
									return (get.realAttitude || get.attitude)(player, current) < 0 && get.distance(player, current) > 1;
								})
							) {
								return 0;
							}
							return 3.2;
						}
					}
				}
				const name = button.link[2];
				const evt = get.event().getParent();
				if (evt.type == "phase") {
					const card = { name: name, nature: button.link[3], isCard: true };
					if (name == "shan") {
						return 2;
					}
					if (evt.type == "dying") {
						if (get.attitude(player, evt.dying) < 2) {
							return false;
						}
						if (name == "jiu") {
							return 2.1;
						}
						return 1.9;
					}
					return player.getUseValue(card);
				}
				return 1;
			},
			backup(links, player) {
				if (typeof links[1] == "number") {
					links.reverse();
				}
				const equip = links[0];
				const name = links[1][2];
				const nature = links[1][3];
				return {
					filterCard: () => false,
					selectCard: -1,
					equip: equip,
					viewAs: {
						name: name,
						nature: nature,
						isCard: true,
					},
					popname: true,
					log: false,
					async precontent(event, trigger, player) {
						player.logSkill("youlong");
						await player.disableEquip(lib.skill.youlong_backup.equip);
						player.addTempSkill("youlong_used", "roundStart");
						player.markAuto("youlong_used", [player.storage.youlong || false]);
						player.changeZhuanhuanji("youlong");
						player.storage.youlong2.add(event.result.card);
					},
				};
			},
			prompt(links, player) {
				if (typeof links[1] == "number") {
					links.reverse();
				}
				const equip = "equip" + links[0];
				const name = links[1][2];
				const nature = links[1][3];
				return "废除自己的" + get.translation(equip) + "栏，视为使用" + (get.translation(nature) || "") + get.translation(name);
			},
		},
		ai: {
			respondSha: true,
			respondShan: true,
			fireAttack: true,
			skillTagFilter(player, tag, arg) {
				if (arg == "respond") {
					return false;
				}
				if (!player.storage.youlong || player.getStorage("youlong_used").includes(true)) {
					return false;
				}
				const name = tag == "respondSha" ? "sha" : "shan";
				if (name == "shan") {
					if (player.getStorage("youlong2").some(item => item.name === "shan")) {
						return false;
					}
				} else if (name == "sha") {
					if ([undefined].concat(lib.inpile_nature.slice(0)).every(nature => player.getStorage("youlong2").some(item => item.name === "sha" && item.nature === nature))) {
						return false;
					}
				} else if (tag == "fireAttack") {
					const type = player.storage.youlong ? "basic" : "trick";
					return get
						.inpileVCardList(info => {
							if (info[0] != type) {
								return false;
							}
							return !player.getStorage("youlong2").some(item => item.name === info[2] && item.nature === info[3]);
						})
						.some(info => {
							return get.tag({ name: info[2], nature: info[3], isCard: true }, "fireDamage");
						});
				}
			},
			order(item, player) {
				if (player && _status.event.type == "phase") {
					let max = 0,
						add = false;
					const type = player.storage.youlong ? "basic" : "trick";
					let list = get
						.inpileVCardList(info => {
							if (info[0] != type) {
								return false;
							}
							return !player.getStorage("youlong2").some(item => item.name === info[2] && item.nature === info[3]);
						})
						.map(info => {
							return { name: info[2], nature: info[3], isCard: true };
						});
					for (const card of list) {
						if (player.getUseValue(card) > 0) {
							const temp = get.order(card);
							if (temp > max) {
								max = temp;
							}
						}
					}
					if (max > 0) {
						max += 0.3;
					}
					return max;
				}
				return 1;
			},
			result: {
				player(player) {
					if (_status.event.dying) {
						return get.attitude(player, _status.event.dying);
					}
					return 1;
				},
			},
		},
		subSkill: { used: { charlotte: true, onremove: true } },
	},
	luanfeng: {
		audio: 2,
		audioname: ["key_sakuya"],
		trigger: { global: "dying" },
		filter(event, player) {
			return event.player.maxHp >= player.maxHp && event.player.hp < 1;
		},
		limited: true,
		skillAnimation: true,
		animationColor: "soil",
		logTarget: "player",
		check(event, player) {
			if (get.attitude(player, event.player) < 4) {
				return false;
			}
			if (
				player.countCards("h", function (card) {
					var mod2 = game.checkMod(card, player, "unchanged", "cardEnabled2", player);
					if (mod2 != "unchanged") {
						return mod2;
					}
					var mod = game.checkMod(card, player, event.player, "unchanged", "cardSavable", player);
					if (mod != "unchanged") {
						return mod;
					}
					var savable = get.info(card).savable;
					if (typeof savable == "function") {
						savable = savable(card, player, event.player);
					}
					return savable;
				}) >=
				1 - event.player.hp
			) {
				return false;
			}
			if (event.player == player || event.player == get.zhu(player)) {
				return true;
			}
			return !player.hasUnknown();
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await trigger.player.recover(3 - trigger.player.hp);
			const list = [],
				target = trigger.player;
			for (let i = 1; i < 6; i++) {
				for (let j = 0; j < target.countDisabledSlot(i); j++) {
					list.push(i);
				}
			}
			if (list.length > 0) {
				await target.enableEquip(list);
			}
			if (list.length < 6) {
				const next = target.drawTo(6 - list.length);
				if (target.storage.kotarou_rewrite) {
					target.storage.kotarou_rewrite = [];
				}
				if (player == target) {
					player.storage.youlong2 = [];
				}
				await next;
			}
		},
	},
	//曹爽，韩遂，何进
	xiaoxi: {
		audio: 2,
		audioname: ["machao", "hansui", "pangde"],
		trigger: {
			player: "enterGame",
			global: "phaseBefore",
		},
		filter(event, player) {
			return event.name != "phase" || game.phaseNumber == 0;
		},
		direct: true,
		async content(event, trigger, player) {
			player.chooseUseTarget({ card: { name: "sha", isCard: true }, prompt: get.prompt("xiaoxi"), prompt2: "视为使用一张【杀】" }).logSkill = "xiaoxi";
		},
	},
	spmouzhu: {
		enable: "phaseUse",
		audio: "mouzhu",
		usable: 1,
		filter(event, player) {
			return game.hasPlayer(current => lib.skill.spmouzhu.filterTarget(null, player, current));
		},
		filterTarget(card, player, target) {
			if (!target.countCards("h")) {
				return false;
			}
			return player != target && (target.hp == player.hp || get.distance(player, target) == 1);
		},
		selectTarget: [1, Infinity],
		async content(event, trigger, player) {
			const target = event.target;
			if (!player.isIn() || !target.countGainableCards(player, "h")) {
				return;
			}
			await target.chooseToGive(player, "h", true);
			if (!player.isIn() || player.countCards("h") <= target.countCards("h")) {
				return;
			}
			let list = ["sha", "juedou"].filter(name => target.canUse(get.autoViewAs({ name }, []), player, false)),
				result;
			if (!list.length) {
				return;
			} else if (list.length == 1) {
				result = { control: list[0] };
			} else {
				result = await target
					.chooseControl(list)
					.set("prompt", "对" + get.translation(player) + "使用一张【杀】或【决斗】。")
					.set("ai", function (event, player) {
						const target = event.player;
						return get.effect(player, { name: "sha" }, target, target) >= get.effect(player, { name: "juedou" }, target, target) ? "sha" : "juedou";
					})
					.forResult();
			}
			if (result?.control) {
				await target.useCard({ name: result.control, isCard: true }, player, "noai");
			}
		},
		ai: {
			order: 7,
			result: {
				target: -1.2,
				player(player, target) {
					if (ui.selected.targets.length) {
						return 0;
					}
					if (target.countCards("h") - player.countCards("h") > 1) {
						return 1;
					}
					if (get.damageEffect(target, player, player, player) > 0) {
						return 1;
					}
					if (player.hp > 3 || (player.countCards("h", "sha") && player.countCards("h", "shan"))) {
						return 0;
					}
					if (player.hp > 2) {
						return -1.1;
					}
					return -2;
				},
			},
		},
	},
	spyanhuo: {
		audio: "yanhuo",
		trigger: { player: "die" },
		forceDie: true,
		skillAnimation: true,
		animationColor: "soil",
		async content(event, trigger, player) {
			player.line(game.players, "green");
			game.addGlobalSkill("spyanhuo_damage");
			game.broadcastAll(() => {
				if (!_status.yanhuo) {
					_status.yanhuo = 0;
				}
				_status.yanhuo++;
			});
		},
		subSkill: {
			damage: {
				trigger: { player: "useCard" },
				forced: true,
				filter(event, player) {
					return event.card.name == "sha";
				},
				async content(event, trigger, player) {
					trigger.baseDamage += _status.yanhuo || 0;
				},
			},
		},
	},
	spniluan: {
		enable: "phaseUse",
		audio: "niluan",
		viewAs: { name: "sha" },
		check(card) {
			return 5.1 - get.value(card);
		},
		filterCard: { color: "black" },
		position: "hes",
		viewAsFilter(player) {
			return player.countCards("hes", lib.skill.spniluan.filterCard) > 0;
		},
		group: "spniluan_clear",
		subSkill: {
			clear: {
				trigger: { player: "useCardAfter" },
				forced: true,
				silent: true,
				charlotte: true,
				filter(event, player) {
					return event.skill == "spniluan" && event.addCount !== false && player.getHistory("sourceDamage", card => card.card == event.card).length == 0;
				},
				async content(event, trigger, player) {
					trigger.addCount = false;
					if (player.stat[player.stat.length - 1].card.sha > 0) {
						player.stat[player.stat.length - 1].card.sha--;
					}
				},
			},
		},
	},
	spweiwu: {
		audio: 2,
		locked: false,
		enable: "phaseUse",
		usable: 1,
		viewAs: {
			name: "shunshou",
			storage: { spweiwu: true },
		},
		filterCard: { color: "red" },
		position: "hes",
		check(card) {
			return 7 - get.value(card);
		},
		mod: {
			targetInRange(card) {
				if (card.storage && card.storage.spweiwu) {
					return true;
				}
			},
		},
	},
	tuogu: {
		audio: 2,
		trigger: { global: "die" },
		filter(event, player) {
			return (
				event.player.getStockSkills("仲村由理", "天下第一").filter(function (skill) {
					var info = get.info(skill);
					return info && !info.juexingji && !info.hiddenSkill && !info.zhuSkill && !info.charlotte && !info.limited && !info.dutySkill;
				}).length > 0
			);
		},
		logTarget: "player",
		skillAnimation: true,
		limited: true,
		animationColor: "thunder",
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			const list = trigger.player.getStockSkills("仲村由理", "天下第一").filter(function (skill) {
				var info = get.info(skill);
				return info && !info.juexingji && !info.hiddenSkill && !info.zhuSkill && !info.charlotte && !info.limited && !info.dutySkill;
			});
			if (list.length == 1) {
				event._result = { control: list[0] };
			} else {
				event._result = await trigger.player
					.chooseControl(list)
					.set("prompt", "选择令" + get.translation(player) + "获得一个技能")
					.set("forceDie", true)
					.set("ai", function () {
						return list.randomGet();
					})
					.forResult();
			}
			player.addSkills(event._result.control);
			game.broadcastAll(function (skill) {
				var list = [skill];
				game.expandSkills(list);
				for (var i of list) {
					var info = lib.skill[i];
					if (!info) {
						continue;
					}
					if (!info.audioname2) {
						info.audioname2 = {};
					}
					info.audioname2.caoshuang = "tuogu";
				}
			}, event._result.control);
		},
	},
	retuogu: {
		audio: "tuogu",
		trigger: { global: "die" },
		filter(event, player) {
			return (
				event.player.getStockSkills("仲村由理", "天下第一").filter(function (skill) {
					var info = get.info(skill);
					return info && !info.juexingji && !info.hiddenSkill && !info.zhuSkill && !info.charlotte && !info.limited && !info.dutySkill;
				}).length > 0
			);
		},
		logTarget: "player",
		check(event, player) {
			var list = event.player.getStockSkills("仲村由理", "天下第一").filter(function (skill) {
				var info = get.info(skill);
				return info && !info.juexingji && !info.hiddenSkill && !info.zhuSkill && !info.charlotte && !info.limited && !info.dutySkill;
			});
			var negSkill = list.some(function (skill) {
				return get.skillRank(skill, "inout") <= 0;
			});
			var att = get.sgnAttitude(event.player, player);
			if (!player.storage.retuogu) {
				if (negSkill && att < 0) {
					return false;
				}
				return true;
			}
			list.sort(function (a, b) {
				return att * (get.skillRank(b, "inout") - get.skillRank(a, "inout"));
			})[0];
			return get.skillRank(list[0], "inout") >= get.skillRank(player.storage.retuogu, "inout");
		},
		async content(event, trigger, player) {
			const list = trigger.player.getStockSkills("仲村由理", "天下第一").filter(function (skill) {
				var info = get.info(skill);
				return info && !info.juexingji && !info.hiddenSkill && !info.zhuSkill && !info.charlotte && !info.limited && !info.dutySkill;
			});
			if (list.length == 1) {
				event._result = { control: list[0] };
			} else {
				event._result = await trigger.player
					.chooseControl(list)
					.set("prompt", "选择令" + get.translation(player) + "获得一个技能")
					.set("forceDie", true)
					.set("ai", function () {
						var att = get.sgnAttitude(_status.event.getTrigger().player, player);
						if (att == 0) {
							return list.randomGet();
						}
						var listx = list
							.map(function (skill) {
								return [skill, get.skillRank(skill, "inout")];
							})
							.sort(function (a, b) {
								return att * (b[1] - a[1]);
							})
							.slice(0, 2);
						var listx2 = [0];
						if (Math.abs(listx[0][1] - listx[1][1]) <= 0.5 && Math.sign(listx[0][1]) == Math.sign(listx[1][1])) {
							listx2.push(1);
						}
						return listx[listx2.randomGet()][0];
					})
					.forResult();
			}
			if (player.storage.retuogu) {
				player.removeSkill(player.storage.retuogu);
			}
			player.storage.retuogu = event._result.control;
			player.markSkill("retuogu");
			player.addSkills(event._result.control);
			game.broadcastAll(function (skill) {
				var list = [skill];
				game.expandSkills(list);
				for (var i of list) {
					var info = lib.skill[i];
					if (!info) {
						continue;
					}
					if (!info.audioname2) {
						info.audioname2 = {};
					}
					info.audioname2.caoshuang = "tuogu";
				}
			}, event._result.control);
		},
		mark: true,
		intro: { content: "当前托孤技能：$" },
	},
	shanzhuan: {
		trigger: { source: "damageSource" },
		audio: 2,
		direct: true,
		filter(event, player) {
			return player != event.player && !event.player.isDisabledJudge() && event.player.countCards("he") && !event.player.countCards("j", card => get.type(card.viewAs || card.name) == "delay");
		},
		async content(event, trigger, player) {
			const result = await player
				.choosePlayerCard(trigger.player, "he", get.prompt("shanzhuan", trigger.player))
				.set("ai", function (card) {
					if (get.attitude(_status.event.player, _status.event.target) >= 0) {
						return 0;
					}
					return get.buttonValue(card);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("shanzhuan", trigger.player);
				const card = result.cards[0];
				trigger.player.$throw(card);
				await game.delayx();
				if (get.type(card, null, false) == "delay") {
					await trigger.player.addJudge(card);
				} else {
					await trigger.player.addJudge({ name: get.color(card, false) == "red" ? "lebu" : "bingliang" }, result.cards);
				}
			}
		},
		group: "shanzhuan_draw",
		subfrequent: ["draw"],
		subSkill: {
			draw: {
				audio: "shanzhuan",
				trigger: { player: "phaseJieshuBegin" },
				frequent: true,
				prompt: "是否发动【擅专】摸一张牌？",
				filter(event, player) {
					return !player.getHistory("sourceDamage").length;
				},
				async content(event, trigger, player) {
					player.draw();
				},
			},
		},
	},
	
	//张道陵
	zlhuji: {
		mod: {
			globalFrom(player, target, distance) {
				return distance - 1;
			},
		},
		audio: 2,
		trigger: { player: "damageEnd" },
		forced: true,
		filter(event, player) {
			return player != _status.currentPhase;
		},
		async content(event, trigger, player) {
			let func = function (result) {
				if (get.color(result) == "red") {
					return 1;
				}
				return 0;
			};
			if (get.itemtype(trigger.source) != "player" || !player.canUse("sha", trigger.source, false)) {
				func = function (result) {
					return 0;
				};
			} else if (get.effect(trigger.source, { name: "sha" }, player, player) < 0) {
				func = function (result) {
					if (get.color(result) == "red") {
						return -1;
					}
					return 0;
				};
			}
			const next = player.judge(func);
			next.judge2 = function (result) {
				return result.color == "red" ? true : false;
			};
			const result = await next.forResult();
			if (result.color == "red" && get.itemtype(trigger.source) == "player" && player.canUse("sha", trigger.source, false)) {
				await player.useCard({ name: "sha", isCard: true }, trigger.source, false, "noai");
			}
		},
	},
	zlshoufu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		delay: false,
		async content(event, trigger, player) {
			await player.draw();
			const filterTarget = function (card, player, target) {
				return target != player && !target.hasSkill("zlshoufu2");
			};
			if (
				!player.countCards("h") ||
				!game.hasPlayer(function (current) {
					return filterTarget(null, player, current);
				})
			) {
				event.finish();
				return;
			}
			const result = await player
				.chooseCardTarget({
					forced: true,
					prompt: "将一张手牌作为“箓”置于其他角色的武将牌上",
					filterTarget: filterTarget,
					filterCard: true,
					position: "h",
					ai1(card) {
						if (get.type2(card, false) == "equip") {
							return 1 - get.value(card);
						}
						return 7 - get.value(card);
					},
					ai2(target) {
						var player = _status.event.player;
						var att = get.attitude(player, target);
						if (att > 0) {
							return -att;
						}
						return -att / get.distance(player, target, "absolute");
					},
				})
				.forResult();
			const target = result.targets[0];
			const cards = result.cards;
			const next = target.addToExpansion(cards, player, "give");
			next.gaintag.add("zlshoufu2");
			player.line(target, "green");
			if (get.mode() !== "identity" || player.identity !== "nei") {
				player.addExpose(0.12);
			}
			target.addSkill("zlshoufu2");
			await next;
			await game.delayx();
		},
		ai: {
			order: 1,
			result: {
				player(player) {
					if (
						game.hasPlayer(function (target) {
							return target != player && !target.hasSkill("zlshoufu2") && get.attitude(player, target) < 0;
						}) ||
						!game.hasPlayer(function (target) {
							return target != player && !target.hasSkill("zlshoufu2") && get.attitude(player, target) > 0;
						})
					) {
						return 1;
					}
					return 0;
				},
			},
		},
	},
	zlshoufu2: {
		marktext: "箓",
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		charlotte: true,
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		mod: {
			cardEnabled(card, player) {
				if (
					player.getExpansions("zlshoufu2").filter(function (magic) {
						return get.type2(magic) == get.type2(card);
					}).length
				) {
					return false;
				}
			},
			cardRespondable(card, player) {
				if (
					player.getExpansions("zlshoufu2").filter(function (magic) {
						return get.type2(magic) == get.type2(card);
					}).length
				) {
					return false;
				}
			},
			cardSavable(card, player) {
				if (
					player.getExpansions("zlshoufu2").filter(function (magic) {
						return get.type2(magic) == get.type2(card);
					}).length
				) {
					return false;
				}
			},
		},
		trigger: {
			player: ["damageEnd", "loseAfter"],
			global: "loseAsyncAfter",
		},
		forced: true,
		sourceSkill: "zlshoufu",
		filter(event, player) {
			var storage = player.getExpansions("zlshoufu2");
			if (!storage.length) {
				return false;
			}
			if (event.name == "damage") {
				return true;
			}
			if (event.type != "discard" || event.getlx === false || event.getParent("phaseDiscard").player != player) {
				return false;
			}
			var num = 0,
				evt = event.getl(player);
			if (!evt || !evt.cards2) {
				return false;
			}
			for (var i of evt.cards2) {
				if (
					storage.filter(function (magic) {
						return get.type2(magic) == get.type2(i, event.hs.includes(i) ? player : false);
					}).length
				) {
					num++;
				}
			}
			return num > 1;
		},
		async content(event, trigger, player) {
			player.removeSkill("zlshoufu2");
		},
	},
	//蔡阳
	yinka: {
		trigger: { player: ["drawBegin", "judgeBegin"] },
		direct: true,
		filter() {
			return ui.cardPile.childNodes.length > 0;
		},
		async content(event, trigger, player) {
			const result = await player.chooseButton(["印卡：请选择要置于牌堆" + (trigger.bottom ? "底" : "顶") + "的牌（先选择的在上）", Array.from(ui.cardPile.childNodes)], [1, trigger.num || 1]).forResult();
			if (result.bool) {
				while (result.links.length) {
					if (trigger.bottom) {
						const card = result.links.shift();
						ui.cardPile.removeChild(card);
						ui.cardPile.appendChild(card);
					} else {
						const card = result.links.pop();
						ui.cardPile.removeChild(card);
						ui.cardPile.insertBefore(card, ui.cardPile.firstChild);
					}
				}
			}
		},
		ai: { isLuckyStar: true },
	},
	//新王允
	
	
	xinjingong: {
		audio: "jingong",
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return (
				event.xinjingong_list &&
				player.countCards("hes", function (card) {
					return card.name == "sha" || get.type(card) == "equip";
				})
			);
		},
		onChooseToUse(event) {
			if (!game.online) {
				var evt = event.getParent();
				if (evt.name != "phaseUse") {
					return;
				}
				if (!evt.xinjingong_list) {
					var list = get.inpile("trick").randomGets(2);
					if (Math.random() < 0.5) {
						list.push("wy_meirenji");
					} else {
						list.push("wy_xiaolicangdao");
					}
					evt.xinjingong_list = list;
				}
				if (!event.xinjingong_list) {
					event.set("xinjingong_list", evt.xinjingong_list);
				}
			}
		},
		chooseButton: {
			dialog(event, player) {
				var list = [];
				for (var i of event.xinjingong_list) {
					list.push(["锦囊", "", i]);
				}
				return ui.create.dialog("矜功", [list, "vcard"]);
			},
			filter(button, player) {
				return lib.filter.filterCard({ name: button.link[2] }, player, _status.event.getParent());
			},
			check(button) {
				return _status.event.player.getUseValue({ name: button.link[2] });
			},
			backup(links, player) {
				return {
					audio: "jingong",
					popname: true,
					position: "hes",
					viewAs: { name: links[0][2] },
					check(card) {
						return 6 - get.value(card);
					},
					filterCard(card) {
						return card.name == "sha" || get.type(card) == "equip";
					},
				};
			},
			prompt(links, player) {
				return "将一张【杀】或装备牌当做" + get.translation(links[0][2]) + "使用";
			},
		},
		ai: {
			order: 2,
			result: {
				player: 1,
			},
		},
	},
	//孙邵
	
	
	//二袁
	neifa: {
		audio: 2,
		trigger: { player: "phaseUseBegin" },
		direct: true,
		async content(event, trigger, player) {
			_status.noclearcountdown = true;
			let result;
			if (
				game.hasPlayer(function (current) {
					return current.countGainableCards(player, "ej") > 0;
				})
			) {
				result = await player
					.chooseControl("cancel2")
					.set("choiceList", ["摸两张牌，然后弃置一张牌", "获得场上的一张牌，然后弃置一张牌"])
					.set("prompt", get.prompt("neifa"))
					.set("ai", function () {
						if (
							game.hasPlayer(function (current) {
								var att = get.attitude(player, current);
								if (att == 0) {
									return false;
								}
								if (att < 0) {
									return (
										current.countCards("e", function (card) {
											return get.value(card, current) > 5;
										}) > 0
									);
								}
								return (
									current.countCards("ej", function (card) {
										return get.position(card) == "j" || get.value(card, current) <= 0;
									}) > 0
								);
							})
						) {
							return 1;
						}
						return 0;
					})
					.forResult();
			} else {
				result = await player.chooseControl("ok", "cancel2").set("prompt", get.prompt2("neifa")).forResult();
			}
			if (result.control == "cancel2") {
				delete _status.noclearcountdown;
				if (!_status.noclearcountdown) {
					game.stopCountChoose();
				}
				event.finish();
				return;
			} else if (result.index == 1) {
				const result2 = await player
					.chooseTarget("请选择一名角色，获得其装备区或判定区内的一张牌", true, function (card, player, target) {
						return target.countGainableCards(player, "ej") > 0;
					})
					.set("ai", function (target) {
						var player = _status.event.player;
						var att = get.attitude(player, target);
						if (
							att > 0 &&
							target.countCards("ej", function (card) {
								return get.position(card) == "j" || get.value(card, target) <= 0;
							})
						) {
							return 2 * att;
						} else if (
							att < 0 &&
							target.countCards("e", function (card) {
								return get.value(card, target) > 5;
							})
						) {
							return -att;
						}
						return -1;
					})
					.forResult();
				delete _status.noclearcountdown;
				if (!_status.noclearcountdown) {
					game.stopCountChoose();
				}
				if (result2.bool) {
					const target = result2.targets[0];
					player.logSkill("neifa", target);
					await player.gainPlayerCard(target, "ej", true);
				}
			} else {
				delete _status.noclearcountdown;
				if (!_status.noclearcountdown) {
					game.stopCountChoose();
				}
				player.logSkill("neifa");
				await player.draw(2);
			}
			const result3 = await player
				.chooseToDiscard(true, "he")
				.set("ai", function (cardx) {
					var card = event.card;
					var player = _status.event.player;
					var num = 0;
					var hs = player.getCards("h");
					var muniu = player.getEquip("muniu");
					var subs = [];
					if (muniu && muniu.cards) {
						hs = hs.concat(muniu.cards);
					}
					if (get.type(cardx) == "basic") {
						var shas = hs.filter(function (card) {
							return card != cardx && get.name(card, player) == "sha" && player.hasValueTarget(card);
						});
						var numx = player.countCards("h", function (card) {
							return get.type2(card, player) != "basic";
						});
						num += Math.min(numx, Math.max(0, shas.length - player.getCardUsable("sha"))) * 0.7;
						num +=
							Math.min(
								player.getCardUsable("sha") + numx,
								shas.filter(function (card) {
									return (
										game.countPlayer(function (current) {
											return player.canUse(card, current) && get.effect(current, card, player, player) > 0;
										}) > 1
									);
								}).length
							) * 1.1;
						var taos = Math.min(
							player.maxHp - player.hp,
							hs.filter(function (card) {
								return cardx != card && get.name(card, player) == "tao";
							}).length
						);
						num += taos * player.getDamagedHp() * 1.2;
					} else {
						var numx = Math.sqrt(
							Math.min(
								5,
								player.countCards("h", function (card) {
									return get.type2(card, player) == "basic";
								})
							)
						);
						if (numx) {
							num +=
								(numx *
									Math.min(
										2,
										hs.filter(function (card) {
											if (card == cardx || get.type(card) != "equip" || !player.hasUseTarget(card)) {
												return false;
											}
											subs.add(get.subtype(card));
											return true;
										}).length
									) *
									(2.5 + player.countCards("e"))) /
								2.5;
						}
						num +=
							hs.filter(function (card) {
								return card != cardx && get.type2(card) == "trick" && player.hasValueTarget(card);
							}).length * 0.65;
					}
					if (get.position(cardx) == "e" && cardx.name != "muniu" && subs.includes(get.subtype(card))) {
						num += 3;
					}
					return num * 1.5 - get.value(cardx);
				})
				.forResult();
			if (result3.bool && result3.cards && result3.cards.length) {
				const name = get.type(result3.cards[0]) == "basic" ? "neifa_basic" : "neifa_nobasic";
				player.addTempSkill(name);
				const num = Math.min(
					5,
					player.countCards("h", function (cardx) {
						return (name == "neifa_basic") != (get.type2(cardx, player) == "basic");
					})
				);
				if (num > 0) {
					player.addMark(name, num, false);
				} else {
					player.storage[name] = 0;
				}
			}
		},
		ai: {
			threaten: 3,
		},
	},
	neifa_basic: {
		mark: true,
		marktext: "伐",
		onremove: true,
		intro: {
			name: "内伐 - 基本牌",
			content: "本回合内不能使用锦囊牌和装备牌，使用【杀】选择目标时可以额外指定一个目标且使用【杀】的目标次数上限+#。",
		},
		mod: {
			cardEnabled(card, player) {
				if (["trick", "equip"].includes(get.type(card, "trick"))) {
					return false;
				}
			},
			cardSavable(card, player) {
				if (["trick", "equip"].includes(get.type(card, "trick"))) {
					return false;
				}
			},
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + player.countMark("neifa_basic");
				}
			},
		},
		trigger: { player: "useCard2" },
		sourceSkill: "neifa",
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			return game.hasPlayer(function (current) {
				return !event.targets.includes(current) && player.canUse(event.card, current);
			});
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("neifa"), "为" + get.translation(trigger.card) + "额外指定一个目标", function (card, player, target) {
					return !_status.event.sourcex.includes(target) && player.canUse(_status.event.card, target);
				})
				.set("sourcex", trigger.targets)
				.set("ai", function (target) {
					var player = _status.event.player;
					return get.effect(target, _status.event.card, player, player);
				})
				.set("card", trigger.card)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					await game.delayx();
				}
				event.targets = result.targets;
			} else {
				event.finish();
				return;
			}
			player.logSkill("neifa", event.targets);
			trigger.targets.addArray(event.targets);
		},
	},
	neifa_nobasic: {
		trigger: { player: "useCard2" },
		direct: true,
		mark: true,
		marktext: "伐",
		onremove: true,
		mod: {
			cardEnabled(card, player) {
				if (get.type(card) == "basic") {
					return false;
				}
			},
			cardSavable(card, player) {
				if (get.type(card) == "basic") {
					return false;
				}
			},
		},
		intro: {
			name: "内伐 - 非基本牌",
			content: "本回合内不能使用基本牌，使用普通锦囊牌选择目标时可以增加或减少一个目标，且本回合的出牌阶段内前两次使用装备牌时摸#张牌。",
		},
		sourceSkill: "neifa",
		filter(event, player) {
			if (get.type(event.card) != "trick") {
				return false;
			}
			if (event.targets && event.targets.length > 0) {
				return true;
			}
			var info = get.info(event.card);
			if (info.allowMultiple == false) {
				return false;
			}
			if (event.targets && !info.multitarget) {
				if (
					game.hasPlayer(function (current) {
						return !event.targets.includes(current) && lib.filter.targetEnabled2(event.card, player, current) && lib.filter.targetInRange(event.card, player, current);
					})
				) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const prompt2 = "为" + get.translation(trigger.card) + "增加或减少一个目标";
			const result = await player
				.chooseTarget(get.prompt("neifa"), function (card, player, target) {
					var player = _status.event.player;
					if (_status.event.targets.includes(target)) {
						return true;
					}
					return lib.filter.targetEnabled2(_status.event.card, player, target) && lib.filter.targetInRange(_status.event.card, player, target);
				})
				.set("prompt2", prompt2)
				.set("ai", function (target) {
					var trigger = _status.event.getTrigger();
					var player = _status.event.player;
					return get.effect(target, trigger.card, player, player) * (_status.event.targets.includes(target) ? -1 : 1);
				})
				.set("targets", trigger.targets)
				.set("card", trigger.card)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					await game.delayx();
				}
				event.targets = result.targets;
			} else {
				event.finish();
				return;
			}
			if (event.targets) {
				player.logSkill("neifa", event.targets);
				if (trigger.targets.includes(event.targets[0])) {
					trigger.targets.removeArray(event.targets);
				} else {
					trigger.targets.addArray(event.targets);
				}
			}
		},
		group: "neifa_use",
	},
	neifa_use: {
		audio: "neifa",
		usable: 2,
		trigger: { player: "useCard" },
		forced: true,
		sourceSkill: "neifa",
		filter(event, player) {
			return get.type(event.card) == "equip" && player.countMark("neifa_nobasic") > 0;
		},
		async content(event, trigger, player) {
			player.draw(player.countMark("neifa_nobasic"));
		},
		ai: {
			reverseOrder: true,
			skillTagFilter(player) {
				if (player.storage.counttrigger && player.storage.counttrigger.neifa_use >= 2) {
					return false;
				}
			},
			effect: {
				player_use(card, player, target) {
					if (player.countSkill("neifa_use") < 2 && get.type(card) == "equip") {
						return [1, player.countMark("neifa_nobasic")];
					}
				},
			},
		},
	},
	//许靖
	
	
	//新1v1
	yanhuo: {
		audio: 2,
		trigger: { player: "die" },
		forceDie: true,
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		direct: true,
		skillAnimation: true,
		animationColor: "thunder",
		async content(event, trigger, player) {
			const next = player
				.chooseTarget(get.prompt2("yanhuo"), function (card, player, target) {
					return target != player && target.countDiscardableCards(player, "he") > 0;
				})
				.set("forceDie", true);
			next.ai = function (target) {
				return -target.countCards("he") * get.attitude(player, target);
			};
			const result = await next.forResult();
			if (result.bool) {
				const target = result.targets[0];
				event.target = target;
				player.logSkill("yanhuo", target);
				event.count = player.countCards("he");
			} else {
				event.finish();
				return;
			}
			while (event.target.countDiscardableCards(player, "he")) {
				player.line(event.target);
				await player.discardPlayerCard(event.target, "he", true).set("forceDie", true);
				event.count--;
				if (!event.count) {
					break;
				}
			}
		},
	},
	mouzhu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return target != player && target.countCards("h") > 0;
		},
		async content(event, trigger, player) {
			const target = event.target;
			if (!player.isIn() || !target.countGainableCards(player, "h")) {
				return;
			}
			await target.chooseToGive(player, "h", true);
			if (!player.isIn() || player.countCards("h") <= target.countCards("h")) {
				return;
			}
			let list = ["sha", "juedou"].filter(name => target.canUse(get.autoViewAs({ name }, []), player, false)),
				result;
			if (!list.length) {
				return;
			} else if (list.length == 1) {
				result = { control: list[0] };
			} else {
				result = await target
					.chooseControl(list)
					.set("prompt", "对" + get.translation(player) + "使用一张【杀】或【决斗】。")
					.set("ai", function (event, player) {
						const target = event.player;
						return get.effect(player, { name: "sha" }, target, target) >= get.effect(player, { name: "juedou" }, target, target) ? "sha" : "juedou";
					})
					.forResult();
			}
			if (result?.control) {
				await target.useCard({ name: result.control, isCard: true }, player, "noai");
			}
		},
		ai: {
			order: 7,
			result: {
				target: -1.2,
				player(player, target) {
					if (target.countCards("h") - player.countCards("h") > 1) {
						return 1;
					}
					if (get.damageEffect(target, player, player, player) > 0) {
						return 1;
					}
					if (player.hp > 3 || (player.countCards("h", "sha") && player.countCards("h", "shan"))) {
						return 0;
					}
					if (player.hp > 2) {
						return -1.1;
					}
					return -2;
				},
			},
		},
	},
	niluan: {
		audio: 2,
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player != player && (event.player.hp > player.hp || event.player.getHistory("useCard", card => card.card.name == "sha").length > 0);
		},
		direct: true,
		clearTime: true,
		async content(event, trigger, player) {
			const next = player.chooseToUse();
			next.logSkill = "niluan";
			next.set("openskilldialog", get.prompt2("niluan"));
			next.set("norestore", true);
			next.set("_backupevent", `${event.name}_backup`);
			next.set("custom", {
				add: {},
				replace: { window() {} },
			});
			next.backup(`${event.name}_backup`);
		},
		subSkill: {
			backup: {
				viewAs: { name: "sha" },
				filterCard: { color: "black" },
				position: "hes",
				selectCard: 1,
				check(card) {
					return 5 - get.value(card);
				},
			},
		},
	},
	cuorui: {
		audio: 2,
		trigger: {
			global: "phaseBefore",
			player: "enterGame",
		},
		forced: true,
		filter(event, player) {
			return player.maxHp > 0 && !get.is.single() && (event.name != "phase" || game.phaseNumber == 0);
		},
		async content(event, trigger, player) {
			player.draw({ num: Math.min(5, player.maxHp) }).set("animate", false);
		},
		group: "cuorui_nojudge",
		subSkill: {
			nojudge: {
				trigger: {
					player: "phaseJudgeBefore",
				},
				forced: true,
				audio: "cuorui",
				filter(event, player) {
					return !player.storage.cuorui && (get.is.single() || player.countCards("j"));
				},
				async content(event, trigger, player) {
					player.storage.cuorui = true;
					trigger.cancel();
					game.log(player, "跳过了", "#g判定阶段");
				},
			},
		},
	},
	liewei: {
		audio: 2,
		trigger: { source: "dieAfter" },
		frequent: true,
		async content(event, trigger, player) {
			player.draw(3);
		},
	},
	//蒋干
	
	
	//统率三军诸葛瑾和文聘
	zhenwei_three: {
		locked: true,
		global: "zhenwei_three_others",
		subSkill: {
			others: {
				mod: {
					globalTo(from, to, distance) {
						if (
							from.side != to.side &&
							game.hasPlayer(function (current) {
								return current != to && current.side == to.side && current.hasSkill("zhenwei_three");
							})
						) {
							return distance + 1;
						}
					},
				},
				sub: true,
			},
		},
	},
	huanshi_three: {
		audio: "huanshi",
		trigger: { global: "judge" },
		filter(event, player) {
			return player.countCards("hes") > 0 && player.side == event.player.side;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseCard(`${get.translation(trigger.player)}的${trigger.judgestr || ""}判定为${get.translation(trigger.player.judging[0])}，${get.prompt(event.skill)}`, "hes", card => {
					const player = get.player();
					const mod2 = game.checkMod(card, player, "unchanged", "cardEnabled2", player);
					if (mod2 != "unchanged") {
						return mod2;
					}
					const mod = game.checkMod(card, player, "unchanged", "cardRespondable", player);
					if (mod != "unchanged") {
						return mod;
					}
					return true;
				})
				.set("ai", card => {
					const trigger = get.event().getTrigger();
					const { player, judging } = get.event();
					const result = trigger.judge(card) - trigger.judge(judging);
					const attitude = get.attitude(player, trigger.player);
					if (attitude == 0 || result == 0) {
						return 0;
					}
					if (attitude > 0) {
						return result - get.value(card) / 2;
					} else {
						return -result - get.value(card) / 2;
					}
				})
				.set("judging", trigger.player.judging[0])
				.forResult();
		},
		popup: false,
		async content(event, trigger, player) {
			const next = player.respond(event.cards, event.name, "highlight", "noOrdering");
			await next;
			const { cards } = next;
			if (cards?.length) {
				if (trigger.player.judging[0].clone) {
					trigger.player.judging[0].clone.classList.remove("thrownhighlight");
					game.broadcast(function (card) {
						if (card.clone) {
							card.clone.classList.remove("thrownhighlight");
						}
					}, trigger.player.judging[0]);
					game.addVideo("deletenode", player, get.cardsInfo([trigger.player.judging[0].clone]));
				}
				await game.cardsDiscard(trigger.player.judging[0]);
				trigger.player.judging[0] = cards[0];
				trigger.orderingCards.addArray(cards);
				game.log(trigger.player, "的判定牌改为", cards);
				await game.delay(2);
			}
		},
		ai: {
			rejudge: true,
			tag: { rejudge: 1 },
		},
	},
	//变权移植
	wanwei: {
		trigger: { target: ["rewriteGainResult", "rewriteDiscardResult"] },
		direct: true,
		preHidden: true,
		filter(event, player) {
			return event.player != player;
		},
		audio: 2,
		async content(event, trigger, player) {
			const prompt = "即将失去" + get.translation(trigger.result.cards) + "，是否发动【挽危】？";
			const next = player.choosePlayerCard(player, prompt, trigger.position);
			next.set("ai", function (button) {
				return 20 - get.value(button.link);
			});
			next.filterButton = trigger.filterButton;
			next.selectButton = trigger.result.cards.length;
			next.setHiddenSkill("wanwei");
			const result = await next.forResult();
			if (result.bool) {
				player.logSkill("wanwei");
				trigger.result.cards = result.links.slice(0);
				trigger.result.links = result.links.slice(0);
				trigger.cards = result.links.slice(0);
				trigger.untrigger();
			}
		},
	},
	gzjili: {
		mod: {
			aiOrder(player, card, num) {
				if (player.isPhaseUsing() && get.subtype(card) == "equip1" && !get.cardtag(card, "gifts")) {
					var range0 = player.getAttackRange();
					var range = 0;
					var info = get.info(card);
					if (info && info.distance && info.distance.attackFrom) {
						range -= info.distance.attackFrom;
					}
					if (player.getEquip(1)) {
						var num = 0;
						var info = get.info(player.getEquip(1));
						if (info && info.distance && info.distance.attackFrom) {
							num -= info.distance.attackFrom;
						}
						range0 -= num;
					}
					range0 += range;
					if (
						range0 == player.getHistory("useCard").length + player.getHistory("respond").length + 2 &&
						player.countCards("h", function (cardx) {
							return get.subtype(cardx) != "equip1" && player.getUseValue(cardx) > 0;
						})
					) {
						return num + 10;
					}
				}
			},
		},
		trigger: { player: ["useCard", "respond"] },
		frequent: true,
		locked: false,
		preHidden: true,
		onremove(player) {
			player.removeTip("gzjili");
		},
		filter(event, player) {
			let count = player.getHistory("useCard").length + player.getHistory("respond").length;
			player.addTip("gzjili", "蒺藜 " + count, true);
			return count == player.getAttackRange();
		},
		audio: 2,
		async content(event, trigger, player) {
			player.draw(player.getHistory("useCard").length + player.getHistory("respond").length);
		},
		ai: {
			threaten: 1.8,
			effect: {
				target_use(card, player, target, current) {
					let used = target.getHistory("useCard").length + target.getHistory("respond").length;
					if (get.subtype(card) == "equip1" && !get.cardtag(card, "gifts")) {
						if (player != target || !player.isPhaseUsing()) {
							return;
						}
						let range0 = player.getAttackRange();
						let range = 0;
						let info = get.info(card);
						if (info && info.distance && info.distance.attackFrom) {
							range -= info.distance.attackFrom;
						}
						if (player.getEquip(1)) {
							let num = 0;
							let info = get.info(player.getEquip(1));
							if (info && info.distance && info.distance.attackFrom) {
								num -= info.distance.attackFrom;
							}
							range0 -= num;
						}
						range0 += range;
						let delta = range0 - used;
						if (delta < 0) {
							return;
						}
						let num = player.countCards("h", function (card) {
							return (get.cardtag(card, "gifts") || get.subtype(card) != "equip1") && player.getUseValue(card) > 0;
						});
						if (delta == 2 && num > 0) {
							return [1, 3];
						}
						if (num >= delta) {
							return "zeroplayertarget";
						}
					} else if (get.tag(card, "respondShan") > 0) {
						if (current < 0 && used == target.getAttackRange() - 1) {
							if (card.name === "sha") {
								if (!target.mayHaveShan(player, "use")) {
									return;
								}
							} else if (!target.mayHaveShan(player)) {
								return 0.9;
							}
							return [1, (used + 1) / 2];
						}
					} else if (get.tag(card, "respondSha") > 0) {
						if (current < 0 && used == target.getAttackRange() - 1 && target.mayHaveSha(player)) {
							return [1, (used + 1) / 2];
						}
					}
				},
			},
		},
	},
	//新服曹笨
	xinshanjia: {
		init(player, skill) {
			player.addSkill("xinshanjia_count");
		},
		onremove(player, skill) {
			player.removeSkill("xinshanjia_count");
		},
		locked: false,
		mod: {
			aiValue(player, card, num) {
				if ((player.storage.xinshanjia || 0) < 3 && get.type(card) == "equip" && !get.cardtag(card, "gifts")) {
					return num / player.hp;
				}
			},
		},
		audio: "shanjia",
		trigger: {
			player: "phaseUseBegin",
		},
		intro: {
			content: "本局游戏内已失去过#张装备牌",
		},
		frequent: true,
		sync(player) {
			var history = player.actionHistory;
			var num = 0;
			for (var i = 0; i < history.length; i++) {
				for (var j = 0; j < history[i].lose.length; j++) {
					if (history[i].lose[j].getParent().name == "useCard") {
						continue;
					}
					num += history[i].lose[j].cards2.filter(function (card) {
						return get.type(card) == "equip";
					}).length;
				}
			}
			player.storage.xinshanjia = num;
			if (num > 0) {
				player.markSkill("xinshanjia");
			}
		},
		async content(event, trigger, player) {
			await player.draw(3);
			lib.skill.xinshanjia.sync(player);
			const num = 3 - player.storage.xinshanjia;
			let result;
			if (num > 0) {
				result = await player.chooseToDiscard("he", true, num).set("ai", get.disvalue).forResult();
			}
			let bool1 = true,
				bool2 = true;
			if (result?.cards?.length) {
				const cards = result.cards;
				for (let i = 0; i < result.cards.length; i++) {
					var type = get.type(result.cards[i], "trick", result.cards[i].original == "h" ? player : false);
					if (type == "basic") {
						bool1 = false;
					}
					if (type == "trick") {
						bool2 = false;
					}
				}
			}
			if (bool1) {
				player.addTempSkill("xinshanjia_sha", "phaseChange");
			}
			if (bool2) {
				player.addTempSkill("xinshanjia_nodis", "phaseChange");
			}
			if (bool1 && bool2) {
				await player.chooseUseTarget({ name: "sha" }, "是否视为使用一张【杀】？", false);
			}
		},
		ai: {
			threaten: 3,
			noe: true,
			reverseOrder: true,
			skillTagFilter(player) {
				if (player.storage.xinshanjia > 2) {
					return false;
				}
			},
			effect: {
				target(card, player, target) {
					if (player.storage.xinshanjia < 3 && get.type(card) == "equip" && !get.cardtag(card, "gifts")) {
						return [1, 3];
					}
				},
			},
		},
		subSkill: {
			count: {
				forced: true,
				silent: true,
				popup: false,
				trigger: {
					player: "loseEnd",
				},
				filter(event, player) {
					return event.cards2 && event.cards2.length > 0;
				},
				async content(event, trigger, player) {
					lib.skill.xinshanjia.sync(player);
				},
			},
			sha: {
				mark: true,
				charlotte: true,
				intro: { content: "使用【杀】的次数上限+1" },
				mod: {
					cardUsable(card, player, num) {
						if (card.name == "sha") {
							return num + 1;
						}
					},
				},
			},
			nodis: {
				mark: true,
				charlotte: true,
				intro: { content: "使用牌无距离限制" },
				mod: {
					targetInRange: () => true,
				},
			},
		},
	},
	//OL马超
	ol_shichou: {
		audio: 2,
		trigger: { player: "useCard2" },
		filter(event, player) {
			return event.card && event.card.name == "sha";
		},
		direct: true,
		async content(event, trigger, player) {
			const num = player.getDamagedHp() + 1;
			const result = await player
				.chooseTarget("是否发动【誓仇】？", "为" + get.translation(trigger.card) + "添加至多" + get.cnNumber(num) + "个目标", [1, num], function (card, player, target) {
					var evt = _status.event.getTrigger();
					return target != player && !evt.targets.includes(target) && lib.filter.targetEnabled2(evt.card, player, target) && lib.filter.targetInRange(evt.card, player, target);
				})
				.set("ai", function (target) {
					return get.effect(target, _status.event.getTrigger().card, _status.event.player);
				})
				.forResult();
			if (result.bool && result.targets && result.targets.length) {
				const targets = result.targets;
				player.logSkill("ol_shichou", targets);
				player.line(targets, trigger.card.nature);
				trigger.targets.addArray(targets);
			}
		},
	},
	dc_olshichou: {
		audio: "ol_shichou",
		trigger: { player: "useCard2" },
		filter(event, player) {
			return (
				event.card &&
				event.card.name == "sha" &&
				player.isDamaged() &&
				game.hasPlayer(function (current) {
					return !event.targets.includes(current) && lib.filter.filterTarget(event.card, player, current);
				})
			);
		},
		direct: true,
		async content(event, trigger, player) {
			const num = Math.min(
				player.getDamagedHp(),
				game.countPlayer(function (current) {
					return !trigger.targets.includes(current) && lib.filter.filterTarget(trigger.card, player, current);
				})
			);
			const next = player.chooseTarget("是否发动【誓仇】，令至多" + get.cnNumber(num) + "名其他角色也成为此【杀】的目标？", [1, num], function (card, player, target) {
				var evt = _status.event.getTrigger();
				return target != player && !evt.targets.includes(target) && lib.filter.targetEnabled2(evt.card, player, target) && lib.filter.targetInRange(evt.card, player, target);
			});
			next.ai = function (target) {
				return get.effect(target, { name: "sha" }, _status.event.player);
			};
			const result = await next.forResult();
			if (result.bool && result.targets && result.targets.length) {
				const targets = result.targets;
				player.logSkill("dc_olshichou", targets);
				player.line(targets, trigger.card.nature);
				trigger.targets.addArray(targets);
				trigger.ol_shichou = true;
				player.addTempSkill("ol_shichou2");
			}
		},
	},
	ol_shichou2: {
		charlotte: true,
		trigger: { player: "useCardAfter" },
		sourceSkill: "ol_shichou",
		filter(event, player) {
			return (
				event.ol_shichou &&
				!player.getHistory("sourceDamage", function (evt) {
					return evt.card == event.card;
				}).length &&
				event.cards.filterInD().length > 0
			);
		},
		forced: true,
		popup: false,
		async content(event, trigger, player) {
			player.gain({ cards: trigger.cards.filterInD(), animate: "gain2" });
		},
	},
	//新大小乔
	new_xingwu: {
		audio: "xingwu",
		trigger: {
			player: "phaseDiscardBegin",
		},
		direct: true,
		intro: {
			content: "expansion",
			markcount: "expansion",
			onunmark(storage, player) {
				player.removeAdditionalSkill("new_luoyan");
			},
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCard("he", get.prompt("new_xingwu"), "将一张牌置于武将牌上作为“舞”")
				.set("ai", function (card) {
					if (_status.event.goon) {
						return 20 - get.value(card);
					}
					return 7 - get.value(card);
				})
				.set("goon", player.needsToDiscard() || player.getExpansions("new_xingwu").length > 1)
				.forResult();
			if (result.bool) {
				player.logSkill("new_xingwu");
				const cards = result.cards;
				const next = player.addToExpansion(cards, player, "give");
				next.gaintag.add("new_xingwu");
				await next;
				if (player.hasSkill("new_luoyan")) {
					player.addAdditionalSkill("new_luoyan", ["oltianxiang", "liuli"]);
				}
			} else {
				event.finish();
				return;
			}
			await game.delayx();
			const choices = [];
			event.addIndex = 0;
			if (player.getExpansions("new_xingwu").length > 2) {
				choices.push("将三张“星舞”牌置入弃牌堆");
			} else {
				event.addIndex++;
			}
			if (
				player.countCards("h", function (card) {
					return lib.filter.cardDiscardable(card, player, "new_xingwu");
				}) > 1
			) {
				choices.push("弃置两张手牌并将武将牌翻面");
			}
			if (choices.length) {
				const result2 = await player
					.chooseControl("cancel2")
					.set("prompt", "星舞：是否发射核弹？")
					.set("choiceList", choices)
					.set("ai", function () {
						var player = _status.event.player;
						if (player.getExpansions("new_xingwu").length > 2) {
							return 0;
						}
						if (player.isTurnedOver() || player.identity == "fan" || player.getEnemies().length == 1) {
							return 0;
						}
						return "cancel2";
					})
					.forResult();
				if (result2.control != "cancel2") {
					const num = result2.index + event.addIndex;
					if (num == 1) {
						await player.chooseToDiscard(true, "h", 2);
						await player.turnOver();
					} else {
						let result3;
						if (player.getExpansions("new_xingwu").length > 3) {
							result3 = await player.chooseButton(["请选择要移去的“星舞”牌", player.getExpansions("new_xingwu")], 3, true).forResult();
						} else {
							result3 = {
								bool: true,
								links: player.getExpansions("new_xingwu").slice(0),
							};
						}
						if (result3.bool && result3.links && result3.links.length == 3) {
							const cards = result3.links;
							await player.loseToDiscardpile(cards);
						} else {
							event.finish();
							return;
						}
					}
				} else {
					event.finish();
					return;
				}
			} else {
				event.finish();
				return;
			}
			const result4 = await player
				.chooseTarget("请选择【星舞】的目标", "弃置其装备区内的所有牌。然后对其造成2点伤害（目标为女性角色则改为1点）", true, lib.filter.notMe)
				.set("ai", function (target) {
					return (
						-get.attitude(_status.event.player, target) *
						Math.sqrt(
							4 +
								target.countCards("e", function (card) {
									return get.value(card, target) > 0;
								})
						) *
						(target.hasSex("female") ? 1 : 2)
					);
				})
				.forResult();
			if (result4.bool && result4.targets && result4.targets.length) {
				const target = result4.targets[0];
				player.line(target, "green");
				const num = target.countCards("e");
				if (num) {
					await player.discardPlayerCard(target, "e", num, true);
				}
				await target.damage(target.hasSex("female") ? 1 : 2);
			}
		},
		ai: {
			threaten: 1.5,
		},
	},
	new_luoyan: {
		init(player) {
			if (player.getExpansions("new_xingwu").length) {
				player.addAdditionalSkill("new_luoyan", ["oltianxiang", "liuli"]);
			}
		},
		onremove(player) {
			player.removeAdditionalSkill("new_luoyan");
		},
		derivation: ["oltianxiang", "liuli"],
		locked: true,
		ai: {
			combo: "new_xingwu",
		},
	},
	//新孙鲁育
	
	
	new_zhixi: {
		mod: {
			cardEnabled(card, player) {
				if (player.storage.new_zhixi2 || player.countMark("new_zhixi") >= player.hp) {
					return false;
				}
			},
			cardUsable(card, player) {
				if (player.storage.new_zhixi2 || player.countMark("new_zhixi") >= player.hp) {
					return false;
				}
			},
			cardSavable(card, player) {
				if (player.storage.new_zhixi2 || player.countMark("new_zhixi") >= player.hp) {
					return false;
				}
			},
		},
		trigger: {
			player: "useCard1",
		},
		forced: true,
		popup: false,
		firstDo: true,
		init(player, skill) {
			player.storage[skill] = 0;
			var evt = _status.event.getParent("phaseUse");
			if (evt && evt.player == player) {
				player.getHistory("useCard", function (evtx) {
					if (evtx.getParent("phaseUse") == evt) {
						player.storage[skill]++;
						if (get.type2(evtx.card) == "trick") {
							player.storage.new_zhixi2 = true;
						}
					}
				});
			}
		},
		onremove(player) {
			player.unmarkSkill("new_meibu");
			delete player.storage.new_zhixi;
			delete player.storage.new_zhixi2;
		},
		async content(event, trigger, player) {
			player.addMark("new_zhixi", 1, false);
			if (get.type2(trigger.card) === "trick") {
				player.storage.new_zhixi2 = true;
			}
		},
		ai: {
			presha: true,
			pretao: true,
			neg: true,
			nokeep: true,
		},
	},
	qingzhong: {
		audio: 2,
		trigger: { player: "phaseUseBegin" },
		check(event, player) {
			if (
				game.hasPlayer(function (current) {
					return current != player && current.isMinHandcard() && get.attitude(player, current) > 0;
				})
			) {
				return true;
			}
			if (player.countCards("h") <= 2) {
				return true;
			}
			// if(player.countCards('h')<=3&&!player.countCards('h','shan')) return true;
			//if(player.countCards('h',{type:'basic'})<=1) return true;
			return false;
		},
		async content(event, trigger, player) {
			player.draw(2);
			player.addTempSkill("qingzhong_give");
		},
		subSkill: {
			give: {
				audio: "qingzhong",
				trigger: { player: "phaseUseEnd" },
				filter(event, player) {
					return !player.isMinHandcard(true);
				},
				forced: true,
				async content(event, trigger, player) {
					const list = game.filterPlayer(function (current) {
						return current.isMinHandcard();
					});
					if (list.length == 1) {
						if (list[0] != player) {
							player.line(list[0], "green");
							await player.swapHandcards(list[0]);
						}
						event.finish();
						return;
					} else {
						const result = await player
							.chooseTarget(true, "清忠：选择一名手牌最少的角色与其交换手牌", function (card, player, target) {
								return target.isMinHandcard();
							})
							.set("ai", function (target) {
								return get.attitude(_status.event.player, target);
							})
							.forResult();
						if (result.bool) {
							const target = result.targets[0];
							if (target != player) {
								player.line(target, "green");
								await player.swapHandcards(target);
							}
						}
					}
				},
			},
		},
	},
	weijing: {
		audio: 2,
		enable: "chooseToUse",
		filter(event, player) {
			if (event.type == "wuxie" || player.hasSkill("weijing_used")) {
				return false;
			}
			for (var name of ["sha", "shan"]) {
				if (event.filterCard({ name: name, isCard: true }, player, event)) {
					return true;
				}
			}
			return false;
		},
		chooseButton: {
			dialog(event, player) {
				var vcards = [];
				for (var name of ["sha", "shan"]) {
					var card = { name: name, isCard: true };
					if (event.filterCard(card, player, event)) {
						vcards.push(["基本", "", name]);
					}
				}
				var dialog = ui.create.dialog("卫境", [vcards, "vcard"], "hidden");
				dialog.direct = true;
				return dialog;
			},
			backup(links, player) {
				return {
					filterCard: () => false,
					selectCard: -1,
					viewAs: {
						name: links[0][2],
						isCard: true,
					},
					popname: true,
					async precontent(event, trigger, player) {
						player.logSkill("weijing");
						player.addTempSkill("weijing_used", "roundStart");
					},
				};
			},
			prompt(links, player) {
				return "卫境：视为使用一张【" + get.translation(links[0][2]) + "】";
			},
		},
		ai: {
			order(item, player) {
				var player = _status.event.player;
				var event = _status.event;
				if (event.filterCard({ name: "sha" }, player, event)) {
					if (
						!player.hasShan() &&
						!game.hasPlayer(function (current) {
							return player.canUse("sha", current) && current.hp == 1 && get.effect(current, { name: "sha" }, player, player) > 0;
						})
					) {
						return 0;
					}
					return 2.95;
				} else {
					var player = _status.event.player;
					if (player.hasSkill("qingzhong_give")) {
						return 2.95;
					}
					return 3.15;
				}
			},
			respondSha: true,
			respondShan: true,
			skillTagFilter(player, tag, arg) {
				if (arg === "respond" || player.hasSkill("weijing_used")) {
					return false;
				}
			},
			result: {
				player: 1,
			},
		},
		subSkill: {
			used: {
				mark: true,
				intro: {
					content: "本轮已发动",
				},
			},
		},
	},
	zishu: {
		audio: 2,
		locked: true,
		subSkill: {
			discard: {
				trigger: { global: "phaseJieshuEnd" },
				audio: "zishu",
				forced: true,
				filter(event, player) {
					if (_status.currentPhase != player) {
						const he = player.getCards("h");
						let bool = false;
						player.getHistory("gain", evt => {
							if (!bool && evt && evt.cards) {
								for (let i = 0; i < evt.cards.length; i++) {
									if (he.includes(evt.cards[i])) {
										bool = true;
									}
									break;
								}
							}
						});
						return bool;
					}
					return false;
				},
				async content(event, trigger, player) {
					const he = player.getCards("h");
					const list = [];
					player.getHistory("gain", evt => {
						if (evt && evt.cards) {
							for (let i = 0; i < evt.cards.length; i++) {
								if (he.includes(evt.cards[i])) {
									list.add(evt.cards[i]);
								}
							}
						}
					});
					player.$throw(list, 1000);
					await player.lose(list, ui.discardPile, "visible");
					game.log(player, "将", list, "置入弃牌堆");
				},
			},
			mark: {
				trigger: {
					player: "gainBegin",
					global: "phaseBeginStart",
				},
				silent: true,
				filter(event, player) {
					return event.name != "gain" || player != _status.currentPhase;
				},
				async content(event, trigger, player) {
					if (trigger.name === "gain") {
						trigger.gaintag.add("zishu");
					} else {
						player.removeGaintag("zishu");
					}
				},
			},
			draw: {
				trigger: {
					player: "gainAfter",
					global: "loseAsyncAfter",
				},
				audio: "zishu",
				forced: true,
				filter(event, player) {
					if (_status.currentPhase != player || event.getg(player).length == 0) {
						return false;
					}
					return event.getParent(2).name != "zishu_draw";
				},
				async content(event, trigger, player) {
					player.draw({ nodelay: true });
				},
			},
		},
		ai: {
			threaten: 1.2,
			nogain: 1,
			skillTagFilter(player) {
				return player != _status.currentPhase;
			},
		},
		group: ["zishu_draw", "zishu_discard", "zishu_mark"],
	},
	
	yingyuan: {
		audio: 2,
		trigger: { player: "useCardAfter" },
		direct: true,
		filter(event, player) {
			if (_status.currentPhase != player) {
				return false;
			}
			if (
				player.getHistory("custom", function (evt) {
					return evt.yingyuan_name == event.card.name;
				}).length > 0
			) {
				return false;
			}
			return event.cards.filterInD().length > 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("yingyuan"), "将" + get.translation(trigger.cards) + "交给一名其他角色", function (card, player, target) {
					return target != player;
				})
				.set("ai", function (target) {
					if (target.hasJudge("lebu")) {
						return 0;
					}
					let att = get.attitude(_status.event.player, target),
						name = _status.event.cards[0].name;
					if (att < 3) {
						return 0;
					}
					if (target.hasSkillTag("nogain")) {
						att /= 10;
					}
					if (name === "sha" && target.hasSha()) {
						att /= 5;
					}
					if (name === "wuxie" && target.needsToDiscard(_status.event.cards)) {
						att /= 5;
					}
					return att / (1 + get.distance(player, target, "absolute"));
				})
				.set("cards", trigger.cards)
				.forResult();
			if (result.bool) {
				player.logSkill("yingyuan", result.targets[0]);
				await result.targets[0].gain(trigger.cards.filterInD(), "gain2");
				player.getHistory("custom").push({ yingyuan_name: trigger.card.name });
			}
		},
	},
	shuimeng: {
		audio: 2,
		trigger: { player: "phaseUseAfter" },
		direct: true,
		filter(event, player) {
			return player.countCards("h");
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt2("shuimeng"), function (card, player, target) {
					return player.canCompare(target);
				})
				.set("ai", function (target) {
					if (!_status.event.goon) {
						return 0;
					}
					return -get.attitude(_status.event.player, target);
				})
				.set(
					"goon",
					player.needsToDiscard() ||
						player.hasCard(function (card) {
							var val = get.value(card);
							if (val < 0) {
								return true;
							}
							if (val <= 5) {
								return card.number >= 11;
							}
							if (val <= 6) {
								return card.number >= 12;
							}
							return false;
						})
				)
				.forResult();
			if (result.bool) {
				player.logSkill("shuimeng", result.targets);
				event.target = result.targets[0];
				const result2 = await player.chooseToCompare(event.target).forResult();
				if (result2.bool) {
					await player.chooseUseTarget({ name: "wuzhong", isCard: true }, true);
				} else {
					await event.target.useCard({ name: "guohe", isCard: true }, player);
				}
			} else {
				event.finish();
				return;
			}
		},
	},
	qianya: {
		audio: 2,
		trigger: { target: "useCardToTargeted" },
		filter(event, player) {
			return get.type(event.card, "trick") == "trick" && player.countCards("h");
		},
		async cost(event, trigger, player) {
			let nh = player.countCards("h");
			event.result = await player
				.chooseCardTarget({
					filterCard: true,
					filterTarget(card, player, target) {
						return target != player;
					},
					selectCard: [1, nh],
					allowChooseAll: true,
					ai1(card) {
						var player = _status.event.player;
						var cardname = _status.event.cardname;
						if (_status.event.du) {
							return -get.value(card, player, "raw");
						} else if (_status.event.shuimeng) {
							if (cardname == "wuzhong") {
								if (
									player.needsToDiscard(2, (i, player) => {
										return !ui.selected.cards.includes(i) && !player.canIgnoreHandcard(i);
									})
								) {
									return 10 - get.value(card, player, "raw");
								}
							} else if (cardname == "guohe") {
								if (
									player.needsToDiscard(-1, (i, player) => {
										return !ui.selected.cards.includes(i) && !player.canIgnoreHandcard(i);
									})
								) {
									return 10 - get.value(card, player, "raw");
								}
							}
							return 0;
						} else if (cardname == "lebu") {
							if (
								player.needsToDiscard(1, (i, player) => {
									return !ui.selected.cards.includes(i) && !player.canIgnoreHandcard(i);
								})
							) {
								return 8 - get.value(card, player, "raw");
							} else {
								if (!ui.selected.cards.length) {
									return 6 - get.value(card, player, "raw");
								}
								return 0;
							}
						} else if (cardname == "shunshou") {
							if (_status.event.nh <= 2) {
								return get.value(card, player, "raw");
							}
						} else if (cardname == "huogong") {
							if (player.hp == 1) {
								return get.value(card, player, "raw");
							}
						}
						if (ui.selected.cards.length) {
							return 0;
						}
						return 7 - get.value(card, player, "raw");
					},
					ai2(target) {
						var att = get.attitude(_status.event.player, target);
						var nh2 = target.countCards("h");
						var num = Math.sqrt(1 + nh2);
						var cardname = _status.event.cardname;
						if (_status.event.du) {
							return 0.5 - att;
						} else if (_status.event.shuimeng) {
							return att / num;
						} else if (cardname == "lebu") {
							return att / num;
						} else if (cardname == "shunshou") {
							if (_status.event.nh <= 2) {
								return att / num;
							}
						} else if (cardname == "huogong") {
							if (_status.event.player.hp == 1) {
								return att / num;
							}
						}
						if (_status.event.nh > nh2 + 1) {
							return att / num;
						}
						return 0;
					},
					du: player.hasCard(function (card) {
						return get.value(card, player, "raw") < 0;
					}),
					shuimeng: (function () {
						if (trigger.card.name == "guohe") {
							return trigger.getParent(2).name == "shuimeng";
						}
						if (trigger.card.name == "wuzhong") {
							return trigger.getParent(3).name == "shuimeng";
						}
					})(),
					nh: nh,
					cardname: trigger.card.name,
					prompt: get.prompt2(event.skill),
				})
				.forResult();
		},
		async content(event, trigger, player) {
			player.give(event.cards, event.targets[0]);
		},
	},
	xianfu: {
		trigger: {
			global: "phaseBefore",
			player: "enterGame",
		},
		locked: true,
		filter(event, player) {
			return game.hasPlayer(current => current != player) && (event.name != "phase" || game.phaseNumber == 0);
		},
		audio: 6,
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget("请选择【先辅】的目标", lib.translate.xianfu_info, true, function (card, player, target) {
					return target != player && (!player.storage.xianfu2 || !player.storage.xianfu2.includes(target));
				})
				.set("ai", function (target) {
					let att = get.attitude(_status.event.player, target);
					if (att > 0) {
						return att + 1;
					}
					if (att == 0) {
						return Math.random();
					}
					return att;
				})
				.set("animate", false)
				.forResult();
		},
		logAudio: () => 2,
		logLine: false,
		async content(event, trigger, player) {
			let [target] = event.targets;
			player.storage.xianfu2 ??= [];
			player.storage.xianfu2.push(target);
			player.addSkill("xianfu2");
			const func = (player, target) => {
				target.storage.xianfu_mark ??= [];
				target.storage.xianfu_mark.add(player);
				target.storage.xianfu_mark.sortBySeat();
				target.markSkill("xianfu_mark", null, null, true);
			};
			if (event.isMine()) {
				func(player, target);
			} else if (player.isOnline2()) {
				player.send(func, player, target);
			}
		},
	},
	xianfu_mark: {
		marktext: "辅",
		intro: {
			name: "先辅",
			content: "当你受到伤害后，$受到等量的伤害，当你回复体力后，$回复等量的体力",
		},
	},
	xianfu2: {
		audio: "xianfu",
		charlotte: true,
		trigger: { global: ["damageEnd", "recoverEnd"] },
		forced: true,
		sourceSkill: "xianfu",
		filter(event, player) {
			if (event.player.isDead() || !player.storage.xianfu2 || !player.storage.xianfu2.includes(event.player) || event.num <= 0) {
				return false;
			}
			if (event.name == "damage") {
				return true;
			}
			return player.isDamaged();
		},
		logAudio(event, player) {
			if (event.name == "damage") {
				return ["xianfu5.mp3", "xianfu6.mp3"];
			}
			return ["xianfu3.mp3", "xianfu4.mp3"];
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const target = trigger.player;
			if (!target.storage.xianfu_mark) {
				target.storage.xianfu_mark = [];
			}
			target.storage.xianfu_mark.add(player);
			target.storage.xianfu_mark.sortBySeat();
			target.markSkill("xianfu_mark");
			await game.delayx();
			await player[trigger.name](trigger.num, "nosource");
		},
		onremove(player) {
			if (!player.storage.xianfu2) {
				return;
			}
			game.countPlayer(function (current) {
				if (player.storage.xianfu2.includes(current) && current.storage.xianfu_mark) {
					current.storage.xianfu_mark.remove(player);
					if (!current.storage.xianfu_mark.length) {
						current.unmarkSkill("xianfu_mark");
					} else {
						current.markSkill("xianfu_mark");
					}
				}
			});
			delete player.storage.xianfu2;
		},
		group: "xianfu3",
	},
	xianfu3: {
		trigger: { global: "dieBegin" },
		silent: true,
		sourceSkill: "xianfu",
		filter(event, player) {
			return event.player == player || (player.storage.xianfu2 && player.storage.xianfu2.includes(event.player));
		},
		async content(event, trigger, player) {
			if (player === trigger.player) {
				lib.skill.xianfu2.onremove(player);
			} else {
				player.storage.xianfu2.remove(event.player);
			}
		},
	},
	chouce: {
		audio: 2,
		audioname2: { sxrm_caocao: "chouce_sxrm_caocao", tw_sxrm_caocao: "chouce_sxrm_caocao" },
		trigger: { player: "damageEnd" },
		getIndex: event => event.num,
		filter(event) {
			return event.num > 0;
		},
		async content(event, trigger, player) {
			const result = await player.judge().forResult();
			const color = result?.color;
			let result2;
			switch (color) {
				case "black":
					if (game.hasPlayer(current => current.countDiscardableCards(player, "hej"))) {
						result2 = await player
							.chooseTarget(
								"弃置一名角色区域内的一张牌",
								(card, player, target) => {
									return target.countDiscardableCards(player, "hej");
								},
								true
							)
							.set("ai", target => {
								const player = get.player();
								let att = get.attitude(player, target);
								if (att < 0) {
									att = -Math.sqrt(-att);
								} else {
									att = Math.sqrt(att);
								}
								return att * lib.card.guohe.ai.result.target(player, target);
							})
							.forResult();
					}
					break;

				case "red": {
					const next = player.chooseTarget("令一名角色摸一张牌");
					if (player.storage.xianfu2?.length) {
						next.set("prompt2", "（若目标为" + get.translation(player.storage.xianfu2) + "则改为摸两张牌）");
					}
					next.set("ai", target => {
						const player = get.player();
						let att = get.attitude(player, target) / Math.sqrt(1 + target.countCards("h"));
						if (target.hasSkillTag("nogain")) {
							att /= 10;
						}
						if (player.storage.xianfu2?.includes(target)) {
							return att * 2;
						}
						return att;
					});
					result2 = await next.forResult();
					break;
				}

				default:
					break;
			}
			if (result2?.bool && result2?.targets?.length) {
				const target = result2.targets[0];
				player.line(target, "green");
				if (color == "black") {
					if (target.countDiscardableCards(player, "hej")) {
						await player.discardPlayerCard(target, "hej", true);
					}
				} else {
					if (player.storage.xianfu2?.includes(target)) {
						target.storage.xianfu_mark ??= [];
						target.storage.xianfu_mark.add(player);
						target.storage.xianfu_mark.sortBySeat();
						target.markSkill("xianfu_mark");
						await target.draw(2);
					} else {
						await target.draw();
					}
				}
			}
		},
		ai: {
			maixie: true,
			maixie_hp: true,
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage")) {
						if (player.hasSkillTag("jueqing", false, target)) {
							return [1, -2];
						}
						if (!target.hasFriend()) {
							return;
						}
						if (target.hp >= 4) {
							return [1, get.tag(card, "damage") * 1.5];
						}
						if (target.hp == 3) {
							return [1, get.tag(card, "damage") * 1];
						}
						if (target.hp == 2) {
							return [1, get.tag(card, "damage") * 0.5];
						}
					}
				},
			},
		},
	},
	fuqi: {
		targetprompt2: target => {
			const player = get.player(),
				card = get.card();
			if (get.type(card) == "trick" || (get.type(card) == "basic" && !["shan", "tao", "jiu", "du"].includes(card.name))) {
				if (target !== player && get.distance(target, player) <= 1) {
					return "不可响应";
				}
			}
		},
		onChooseToUse(event) {
			event.targetprompt2.add(lib.skill.fuqi.targetprompt2);
		},
		onChooseTarget(event) {
			event.targetprompt2.add(lib.skill.fuqi.targetprompt2);
		},
		audio: 2,
		forced: true,
		trigger: {
			player: "useCard",
		},
		filter(event, player) {
			return (
				event.card &&
				(get.type(event.card) == "trick" || (get.type(event.card) == "basic" && !["shan", "tao", "jiu", "du"].includes(event.card.name))) &&
				game.hasPlayer(function (current) {
					return current != player && get.distance(current, player) <= 1;
				})
			);
		},
		async content(event, trigger, player) {
			trigger.directHit.addArray(
				game.filterPlayer(current => {
					return current !== player && get.distance(current, player) <= 1;
				})
			);
		},
		ai: {
			directHit_ai: true,
			skillTagFilter(player, tag, arg) {
				return get.distance(arg.target, player) <= 1;
			},
		},
	},
	wylianji: {
		enable: "phaseUse",
		audio: 2,
		usable: 1,
		filter(event, player) {
			return player.hasCard(lib.skill.wylianji.filterCard);
		},
		check(card) {
			if (card.name == "sha") {
				return 1;
			} else {
				if (get.tag(card, "damage")) {
					if (get.tag(card, "multineg")) {
						return 5;
					}
					return 2;
				}
			}
			return 0;
		},
		filterCard(card) {
			return get.name(card) == "sha" || (get.type(card, "trick") == "trick" && get.color(card) == "black" && !get.info(card).multitarget && get.info(card).enable);
		},
		filterTarget(card, player, target) {
			return (
				target != player &&
				!target.isMin() &&
				(player.canUse(card, target, false) ||
					game.hasPlayer(function (current) {
						return current != player && target.canUse(card, current);
					}))
			);
		},
		discard: false,
		lose: true,
		delay: false,
		async content(event, trigger, player) {
			const { target, cards } = event;
			await player.showCards(get.translation(player) + "对" + get.translation(target) + "发动了【连计】", cards);
			let equip1 = get.cardPile2(function (card) {
				return get.subtype(card) == "equip1";
			}, "random");
			if (!equip1) {
				player.popup("杯具");
				game.log("牌堆中无装备");
				event.finish();
				return;
			}
			if (equip1.name == "qinggang" && !lib.inpile.includes("qibaodao")) {
				equip1.remove();
				equip1 = game.createCard2("qibaodao", equip1.suit, equip1.number);
			}
			target.$draw(equip1);
			await target.chooseUseTarget(true, equip1, "nothrow", "nopopup");
			await game.delay();
			game.updateRoundNumber();
			const card = cards[0];
			const bool1 = game.hasPlayer(function (current) {
				return current != player && target.canUse(card, current);
			});
			const bool2 = player.canUse(card, target, false);
			let controlResult;
			if (bool1 && bool2) {
				controlResult = await target
					.chooseControl(function () {
						return 0;
					})
					.set("choiceList", ["对除" + get.translation(player) + "以外的角色使用" + get.translation(cards) + "，并将装备区里的武器牌交给该牌的一个目标角色", "视为" + get.translation(player) + "对你使用" + get.translation(cards) + "，并将装备区内的武器牌交给" + get.translation(player)])
					.forResult();
			} else if (bool1) {
				event.directindex = 0;
			} else if (bool2) {
				event.directindex = 1;
			} else {
				event.finish();
				return;
			}
			if (controlResult && typeof event.directindex != "number") {
				event.directindex = controlResult.index;
			}
			if (event.directindex == 1) {
				event.insert(lib.skill.wylianji.content_use, {
					player: player,
					target: target,
					card: card,
				});
			} else {
				event.insert(lib.skill.wylianji.content_give, {
					player: target,
					card: card,
					targets: game.filterPlayer(function (current) {
						return current != player;
					}),
				});
			}
		},
		async content_use(event, trigger, player) {
			const { card, target } = event;
			await player.useCard(card, target);
			if (!get.owner(card)) {
				await target.gain(card, "gain2");
			}
			const equip1 = target.getEquips(1);
			if (equip1.length) {
				await game.delay();
				await target.give(equip1, player);
				target.line(player);
			}
		},
		async content_give(event, trigger, player) {
			const { card, targets } = event;
			const select = get.select(get.info(card).selectTarget);
			let result;
			if (select[1] == -1) {
				for (let i = 0; i < targets.length; i++) {
					if (!player.canUse(card, targets[i])) {
						targets.splice(i--, 1);
					}
				}
				if (targets.length) {
					await player.useCard(card, targets);
				}
				event.list = targets.slice(0);
			} else {
				result = await player
					.chooseTarget(select, "选择" + get.translation(card) + "的目标", true, function (cardx, player, target) {
						var card = _status.event.card;
						return _status.event.targets.includes(target) && player.canUse(card, target);
					})
					.set("ai", function (target) {
						var card = _status.event.card;
						var player = _status.event.player;
						return get.effect(target, card, player, player);
					})
					.set("targets", targets)
					.set("card", card)
					.forResult();
				if (result.bool) {
					await player.useCard(card, result.targets);
					event.list = result.targets.slice(0);
				}
			}
			const equip1 = player.getEquips(1);
			if (equip1.length) {
				for (let i = 0; i < event.list.length; i++) {
					if (event.list[i].isDead()) {
						event.list.splice(i--, 1);
					}
				}
				if (event.list.length > 1) {
					const result2 = await player
						.chooseTarget(true, "将" + get.translation(equip1) + "交给一名角色", function (card, player, target) {
							return _status.event.list.includes(target);
						})
						.set("ai", function (target) {
							return get.attitude(player, target);
						})
						.set("list", _status.event.list)
						.forResult();
					event.equip1 = equip1;
					if (result2.bool && result2.targets.length && event.equip1) {
						await player.give(event.equip1, result2.targets[0]);
						player.line(result2.targets);
					}
				} else {
					if (event.list.length == 1) {
						await player.give(equip1, event.list[0]);
						player.line(event.list);
					}
					event.finish();
					return;
				}
			} else {
				event.finish();
				return;
			}
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					if (ui.selected.cards.length) {
						var card = ui.selected.cards[0];
						var bool = card.name != "sha";
						if (
							game.hasPlayer(function (current) {
								return target.canUse(card, current, bool) && get.effect(current, card, target, player) > 0;
							})
						) {
							var num = 1;
							if (target.getEquip(1)) {
								num = 0.6;
							}
							if (target.hasSkillTag("noe")) {
								num *= 2;
							}
							return num;
						}
					}
					return 0;
				},
			},
		},
	},
	moucheng: {
		audio: 2,
		derivation: ["jingong", "wy_meirenji", "wy_xiaolicangdao"],
		trigger: { global: "damageEnd" },
		forced: true,
		popup: false,
		filter(event, player) {
			return event.source != player && event.getParent(2).name == "useCard" && event.getParent(4).name == "wylianji";
		},
		init(player) {
			player.storage.moucheng = 0;
		},
		intro: {
			content: "已造成#点伤害",
		},
		juexingji: true,
		async content(event, trigger, player) {
			player.storage.moucheng += trigger.num;
			if (player.hasSkill("moucheng")) {
				player.markSkill("moucheng");
				player.syncStorage("moucheng");
			}
			if (player.storage.moucheng >= 3) {
				event.trigger("mouchengAwaken");
			}
		},
		group: "moucheng_awaken",
		subSkill: {
			awaken: {
				audio: "moucheng",
				trigger: { player: "mouchengAwaken" },
				forced: true,
				skillAnimation: true,
				animationColor: "gray",
				async content(event, trigger, player) {
					player.awakenSkill("moucheng");
					player.changeSkills(["jingong"], ["wylianji"]);
				},
			},
		},
		ai: {
			combo: "wylianji",
		},
	},
	jingong: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return (
				event.xinjingong_list &&
				player.countCards("hes", function (card) {
					return card.name == "sha" || get.type(card) == "equip";
				})
			);
		},
		onChooseToUse(event) {
			if (!game.online) {
				var evt = event.getParent();
				if (evt.name != "phaseUse") {
					return;
				}
				if (!evt.xinjingong_list) {
					var list = get.inpile("trick").randomGets(2);
					if (Math.random() < 0.5) {
						list.push("wy_meirenji");
					} else {
						list.push("wy_xiaolicangdao");
					}
					evt.xinjingong_list = list;
				}
				if (!event.xinjingong_list) {
					event.set("xinjingong_list", evt.xinjingong_list);
				}
			}
		},
		chooseButton: {
			dialog(event, player) {
				var list = [];
				for (var i of event.xinjingong_list) {
					list.push(["锦囊", "", i]);
				}
				return ui.create.dialog("矜功", [list, "vcard"]);
			},
			filter(button, player) {
				return lib.filter.filterCard({ name: button.link[2] }, player, _status.event.getParent());
			},
			check(button) {
				return _status.event.player.getUseValue({ name: button.link[2] });
			},
			backup(links, player) {
				return {
					audio: "jingong",
					popname: true,
					position: "hes",
					viewAs: { name: links[0][2] },
					check(card) {
						return 6 - get.value(card);
					},
					filterCard(card) {
						return card.name == "sha" || get.type(card) == "equip";
					},
					async precontent(event, trigger, player) {
						player.addTempSkill("jingong2");
					},
				};
			},
			prompt(links, player) {
				return "将一张【杀】或装备牌当做" + get.translation(links[0][2]) + "使用";
			},
		},
		ai: {
			order: 2,
			result: {
				player(player) {
					if ((player.hp <= 2 || player.needsToDiscard()) && !player.getStat("damage")) {
						return 0;
					}
					return 1;
				},
			},
		},
	},
	jingong2: {
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		sourceSkill: "jingong",
		filter(event, player) {
			return !player.getStat("damage");
		},
		async content(event, trigger, player) {
			player.loseHp();
		},
	},
	jingong3: { charlotte: true },
	weikui: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return target != player && target.countCards("h");
		},
		async content(event, trigger, player) {
			const { target } = event;
			await player.loseHp();
			if (target.countCards("h", "shan")) {
				const viewNext = player.viewHandcards(target);
				let useCardNext;
				if (player.canUse({ name: "sha", isCard: true }, target, false)) {
					useCardNext = player.useCard({ name: "sha", isCard: true }, target, false);
				}
				player.storage.weikui2 = target;
				player.addTempSkill("weikui2");
				await viewNext;
				if (useCardNext) {
					await useCardNext;
				}
			} else {
				await player.discardPlayerCard(target, "visible", true, "h").set("ai", function (button) {
					return get.value(button.link, _status.event.target);
				});
			}
		},
		ai: {
			order: 8,
			result: {
				target(player, target) {
					if (player.hp <= 2) {
						return 0;
					}
					if (player.hp == 3) {
						return target.hp <= 2 ? -1 : 0;
					}
					return -1;
				},
			},
		},
	},
	weikui2: {
		onremove: true,
		mod: {
			globalFrom(from, to) {
				if (to == from.storage.weikui2) {
					return -Infinity;
				}
			},
		},
		mark: "character",
		intro: {
			content: "与$的距离视为1直到回合结束",
		},
	},
	lizhan: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		direct: true,
		filter(event, player) {
			for (var i = 0; i < game.players.length; i++) {
				if (game.players[i].isDamaged()) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("lizhan"), "令任意名已受伤的角色各摸一张牌", [1, Infinity], function (card, player, target) {
					return target.isDamaged();
				})
				.set("ai", function (target) {
					return get.attitude(player, target);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("lizhan", result.targets);
				await game.asyncDraw(result.targets);
			}
		},
		ai: {
			expose: 0.3,
			threaten: 1.3,
		},
	},
	xinfenyue: {
		enable: "phaseUse",
		usable(skill, player) {
			return game.players.length - player.getFriends(true).length;
		},
		audio: "fenyue",
		filter(event, player) {
			if (!player.countCards("h")) {
				return false;
			}
			return game.hasPlayer(target => lib.skill.fenyue.filterTarget(null, player, target));
		},
		filterTarget(event, player, target) {
			return player.canCompare(target);
		},
		async content(event, trigger, player) {
			const { target } = event;
			const result = await player.chooseToCompare(target).forResult();
			if (!result.bool) {
				event.finish();
			}
			event.num = result.num1;
			if (event.finished) {
				return;
			}
			if (event.num <= 5 && target.countGainableCards(player, "he") > 0) {
				await player.gainPlayerCard(target, "he", true);
			}
			if (event.num <= 9) {
				const card = get.cardPile2(function (x) {
					return x.name == "sha";
				});
				if (card) {
					await player.gain(card, "gain2");
				}
			}
			if (event.num <= 13) {
				const card = { name: "sha", nature: "thunder" };
				if (player.canUse(card, target, false)) {
					await player.useCard(card, target, false);
				}
			}
		},
		ai: {
			order: 4,
			result: {
				target(player, target) {
					var sort = function (a, b) {
						return b.number - a.number;
					};
					var ps = player.getCards("h").sort(sort);
					var ts = target.getCards("h").sort(sort);
					if (ps[0].number > ts[0].number) {
						var effect = get.effect(target, { name: "sha", nature: "thunder" }, player, player);
						if (ps[0].number < 6 && target.countCards("he") > 1) {
							effect -= 2;
						}
						if (ps[0].number < 10) {
							effect -= 1;
						}
						return effect;
					}
					return ps.length >= ts.length ? -0.5 : 0;
				},
			},
		},
	},
	
	fenyue2: {
		mark: true,
		mod: {
			cardEnabled2(card) {
				if (get.position(card) == "h") {
					return false;
				}
			},
		},
		intro: {
			content: "不能使用或打出手牌",
		},
	},

	
	
	hengjiang: {
		audio: 2,
		trigger: { player: "damageEnd" },
		preHidden: true,
		check(event, player) {
			return get.attitude(player, _status.currentPhase) < 0 || !_status.currentPhase.needsToDiscard(2);
		},
		filter(event) {
			return _status.currentPhase && _status.currentPhase.isIn() && event.num > 0;
		},
		logTarget() {
			return _status.currentPhase;
		},
		async content(event, trigger, player) {
			const source = _status.currentPhase;
			if (source.hasSkill("hengjiang2")) {
				source.storage.hengjiang2 += trigger.num;
				source.storage.hengjiang3.add(player);
				source.updateMarks();
			} else {
				source.storage.hengjiang3 = [player];
				source.storage.hengjiang2 = trigger.num;
				source.addTempSkill("hengjiang2");
			}
		},
		ai: {
			maixie_defend: true,
		},
	},
	hengjiang2: {
		mark: true,
		charlotte: true,
		intro: {
			content: "手牌上限-#",
		},
		mod: {
			maxHandcard(player, num) {
				return num - player.storage.hengjiang2;
			},
		},
		onremove(player) {
			delete player.storage.hengjiang2;
			delete player.storage.hengjiang3;
		},
		trigger: { player: "phaseDiscardEnd" },
		sourceSkill: "hengjiang",
		filter(event, player) {
			if (event.cards && event.cards.length) {
				return false;
			}
			var players = player.storage.hengjiang3;
			for (var i = 0; i < players.length; i++) {
				if (players[i].isIn()) {
					return true;
				}
			}
			return false;
		},
		forced: true,
		popup: false,
		async content(event, trigger, player) {
			const players = player.storage.hengjiang3;
			for (const current of players) {
				if (current.isIn()) {
					current.logSkill("hengjiang");
					current.line(player, "green");
				}
			}
			game.asyncDraw(player.storage.hengjiang3);
		},
	},
	rehengjiang: {
		audio: "hengjiang",
		trigger: { player: "damageEnd" },
		getIndex: event => event.num,
		check(event, player) {
			return get.attitude(player, _status.currentPhase) < 0 || !_status.currentPhase.needsToDiscard(2);
		},
		filter(event) {
			return _status.currentPhase?.isIn() && event.num > 0;
		},
		logTarget: () => _status.currentPhase,
		preHidden: true,
		async content(event, trigger, player) {
			const source = _status.currentPhase;
			source.addTempSkill(event.name + "_effect");
			source.addMark(event.name + "_effect", 1, false);
			player.addTempSkill(event.name + "_draw");
		},
		ai: { maixie_defend: true },
		subSkill: {
			effect: {
				charlotte: true,
				onremove: true,
				intro: { content: "手牌上限-#" },
				mod: {
					maxHandcard(player, num) {
						return num - player.countMark("rehengjiang_effect");
					},
				},
			},
			draw: {
				audio: "hengjiang",
				trigger: { global: "phaseEnd" },
				forced: true,
				charlotte: true,
				filterx(event, player) {
					return (
						event.player.hasMark("rehengjiang_effect") &&
						!event.player.hasHistory("lose", evt => {
							return evt.type == "discard" && evt.cards2.length && evt.getParent("phaseDiscard").player == event.player;
						})
					);
				},
				logTarget: "player",
				async content(event, trigger, player) {
					if (lib.skill[event.name].filterx(trigger, player)) {
						const num = player.getHistory("useSkill", evt => evt.skill == "rehengjiang" && evt.targets.includes(trigger.player)).length;
						if (num > 0) {
							await player.draw(num);
						}
					} else {
						await player.draw();
					}
				},
			},
		},
	},
	shuangren: {
		audio: 2,
		trigger: { player: "phaseUseBegin" },
		direct: true,
		preHidden: true,
		filter(event, player) {
			return (
				player.countCards("h") > 0 &&
				game.hasPlayer(function (current) {
					return current != player && player.canCompare(current);
				})
			);
		},
		async content(event, trigger, player) {
			let goon;
			if (player.needsToDiscard() > 1) {
				goon = player.hasCard(function (card) {
					return card.number > 10 && get.value(card) <= 5;
				});
			} else {
				goon = player.hasCard(function (card) {
					return (card.number >= 9 && get.value(card) <= 5) || get.value(card) <= 3;
				});
			}
			const result = await player
				.chooseTarget(get.prompt2("shuangren"), function (card, player, target) {
					return player.canCompare(target);
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					if (_status.event.goon && get.attitude(player, target) < 0) {
						return get.effect(target, { name: "sha" }, player, player);
					}
					return 0;
				})
				.set("goon", goon)
				.setHiddenSkill(event.name)
				.forResult();
			if (result.bool) {
				event.target = result.targets[0];
				player.logSkill("shuangren", event.target);
				const result2 = await player.chooseToCompare(event.target).forResult();
				if (result2.bool) {
					const target = event.target;
					if (
						game.hasPlayer(function (current) {
							if (target == current) {
								return false;
							}
							if (!player.canUse("sha", current, false)) {
								return false;
							}
							return target.isFriendOf(current);
						})
					) {
						const str = "对一名与" + get.translation(target) + "势力相同的";
						const result3 = await player
							.chooseTarget(str + "角色使用一张杀", true, function (card, player, target) {
								if (!player.canUse("sha", target, false)) {
									return false;
								}
								if (get.mode() == "guozhan") {
									return target.isFriendOf(_status.event.identity);
								}
								return true;
							})
							.set("ai", function (target) {
								var player = _status.event.player;
								return get.effect(target, { name: "sha" }, player, player);
							})
							.set("identity", target)
							.forResult();
						if (result3.bool && result3.targets && result3.targets.length) {
							await player.useCard({ name: "sha", isCard: true }, result3.targets[0], false);
						}
					} else {
						await player.useCard({ name: "sha", isCard: true }, target, false);
						event.finish();
					}
				} else {
					player.addTempSkill("zishou2");
					event.finish();
				}
			} else {
				event.finish();
			}
		},
	},
	
	
	sheyan: {
		audio: 2,
		trigger: { target: "useCardToTarget" },
		filter(event, player) {
			if (!event.targets?.includes(player)) {
				return false;
			}
			const info = get.info(event.card);
			if (!info || info.type != "trick") {
				return false;
			}
			if (info.multitarget) {
				return false;
			}
			if (event.targets.length > 1) {
				return true;
			}
			return game.hasPlayer(current => {
				return !event.targets.includes(current) && lib.filter.targetEnabled2(event.card, event.player, current);
			});
		},
		async cost(event, trigger, player) {
			const bool1 = game.hasPlayer(current => {
				return !trigger.targets.includes(current) && lib.filter.targetEnabled2(trigger.card, trigger.player, current);
			});
			const bool2 = trigger.targets.length > 1;
			let str = "";
			if (bool1) {
				str += `为${get.translation(trigger.card)}增加一个目标`;
			}
			if (bool1 && bool2) {
				str += `，或`;
			}
			if (bool2) {
				str += `令${get.translation(trigger.card)}对其中一个目标无效`;
			}
			const next = player
				.chooseTarget(get.prompt(event.skill), str, (card, player, target) => {
					const trigger = get.event().getTrigger();
					if (trigger.targets.includes(target) && trigger.targets.length > 1) {
						return true;
					}
					return !trigger.targets.includes(target) && lib.filter.targetEnabled2(trigger.card, trigger.player, target);
				})
				.set("ai", target => {
					const player = get.player();
					const trigger = get.event().getTrigger();
					return get.effect(target, trigger.card, player, player) * (trigger.targets.includes(target) ? -1 : 1);
				})
				.set("targets", trigger.targets);
			next.targetprompt2.add(target => {
				const trigger = get.event().getTrigger();
				if (!target.classList.contains("selectable") || !trigger.targets.includes(target)) {
					return;
				}
				return "可无效";
			});
			event.result = await next.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			event.type = trigger.targets.includes(target) ? "remove" : "add";
			if (!event.isMine() && !event.isOnline()) {
				await game.delayx();
			}
			if (event.type == "remove") {
				trigger.getParent().excluded.add(target);
				game.log(trigger.card, "对", target, "无效");
			} else {
				trigger.targets.add(target);
				game.log(target, "成为了", trigger.card, "的目标");
			}
		},
		ai: { expose: 0.2 },
	},
	bingzheng: {
		audio: 2,
		trigger: { player: "phaseUseEnd" },
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt2("bingzheng"), function (card, player, target) {
					return target.countCards("h") != target.hp;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					var att = get.attitude(player, target);
					var nh = target.countCards("h");
					if (att > 0) {
						if (nh == target.hp - 1) {
							if (player == target) {
								return att + 1;
							}
							return att + 2;
						}
						if (player == target && player.needsToDiscard()) {
							return att / 3;
						}
						return att;
					} else {
						if (nh == target.hp + 1) {
							return -att;
						}
						if (nh == 0) {
							return 0;
						}
						return -att / 2;
					}
				})
				.forResult();
			if (result.bool) {
				player.logSkill("bingzheng", result.targets);
				event.target = result.targets[0];
			} else {
				event.finish();
				return;
			}
			let result2;
			if (event.target.countCards("h")) {
				result2 = await player
					.chooseControl(function (event, player) {
						var target = event.target;
						if (get.attitude(player, target) < 0) {
							return 1;
						}
						return 0;
					})
					.set("choiceList", ["令" + get.translation(event.target) + "摸一张牌", "令" + get.translation(event.target) + "弃置一张手牌"])
					.forResult();
			} else {
				event.directfalse = true;
			}
			if (event.directfalse || result2.index == 0) {
				await event.target.draw();
			} else {
				await event.target.chooseToDiscard("h", true);
			}
			if (event.target.countCards("h") == event.target.hp) {
				const drawNext = player.draw();
				if (event.target == player) {
					event.finish();
					return;
				}
				const next = player.chooseCard("是否交给" + get.translation(event.target) + "一张牌？", "he");
				next.set("ai", function (card) {
					if (get.position(card) != "h") {
						return 0;
					}
					if (_status.event.shan && card.name == "shan") {
						return 11;
					}
					if (_status.event.goon) {
						return 10 - get.value(card);
					}
					return -get.value(card, _status.event.player, "raw");
				});
				if (get.attitude(player, event.target) > 1 && player.countCards("h", "shan") > 1 && player.countCards("h") > event.target.countCards("h")) {
					next.set("shan", true);
				}
				if (get.attitude(player, event.target) > 0 && player.needsToDiscard()) {
					next.set("goon", true);
				}
				await drawNext;
				const result3 = await next.forResult();
				if (result3.bool) {
					await player.give(result3.cards, event.target);
				}
			} else {
				event.finish();
			}
		},
		ai: {
			expose: 0.2,
			threaten: 1.4,
		},
	},
	fuman: {
		audio: 2,
		enable: "phaseUse",
		filterTarget(card, player, target) {
			if (target == player) {
				return false;
			}
			return !player.getStorage("fuman_used").includes(target);
		},
		filter(event, player) {
			return player.countCards("h") > 0 && game.hasPlayer(current => lib.skill.fuman.filterTarget(null, player, current));
		},
		discard: false,
		lose: false,
		delay: false,
		filterCard: true,
		async content(event, trigger, player) {
			const { cards, target } = event;
			player.addTempSkill(`${event.name}_used`, "phaseChange");
			player.markAuto(`${event.name}_used`, target);
			const next = player.give(cards, target);
			next.gaintag.add(event.name);
			await next;
			target.addSkill(`${event.name}2`);
			player.addSkill(`${event.name}_draw`);
		},
		check(card) {
			return 6 - get.value(card);
		},
		ai: {
			order: 2,
			result: {
				target(player, target) {
					if (!target.hasSha()) {
						return 1.2;
					}
					return 1;
				},
			},
		},
		subSkill: {
			used: {
				charlotte: true,
				onremove: true,
				intro: {
					content: `已发动过的目标：$`,
				},
			},
			draw: {
				trigger: { global: "useCardAfter" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					return event.player.hasHistory("lose", function (evt) {
						const evtx = evt.relatedEvent || evt.getParent();
						if (evtx != event) {
							return false;
						}
						for (var i in evt.gaintag_map) {
							if (evt.gaintag_map[i].includes("fuman")) {
								return true;
							}
						}
						return false;
					});
				},
				logTarget: "player",
				async content(event, trigger, player) {
					player.draw(
						trigger.player.hasHistory("sourceDamage", evt => {
							return evt.card === trigger.card;
						})
							? 2
							: 1
					);
				},
			},
		},
	},
	fuman2: {
		charlotte: true,
		mod: {
			aiOrder(player, card, num) {
				if (get.itemtype(card) == "card" && card.hasGaintag("fuman")) {
					return num + 1;
				}
			},
			cardname(card, player) {
				if (get.itemtype(card) == "card" && card.hasGaintag("fuman")) {
					return "sha";
				}
			},
		},
	},
	qizhou: {
		trigger: { player: ["phaseBefore", "equipEnd", "loseEnd"] },
		forced: true,
		popup: false,
		derivation: ["mashu", "reyingzi", "reduanbing", "fenwei"],
		filter(event, player) {
			if (player.equiping) {
				return false;
			}
			var suits = [];
			var es = player.getCards("e");
			for (var i = 0; i < es.length; i++) {
				suits.add(get.suit(es[i]));
			}
			if (player.additionalSkills.qizhou) {
				return player.additionalSkills.qizhou.length != suits.length;
			} else {
				return suits.length > 0;
			}
		},
		async content(event, trigger, player) {
			const suits = [];
			const es = player.getCards("e");
			for (const card of es) {
				suits.add(get.suit(card));
			}
			player.removeAdditionalSkill("qizhou");
			switch (suits.length) {
				case 1:
					player.addAdditionalSkill("qizhou", ["mashu"]);
					break;
				case 2:
					player.addAdditionalSkill("qizhou", ["mashu", "reyingzi"]);
					break;
				case 3:
					player.addAdditionalSkill("qizhou", ["mashu", "reyingzi", "reduanbing"]);
					break;
				case 4:
					player.addAdditionalSkill("qizhou", ["mashu", "reyingzi", "reduanbing", "fenwei"]);
					break;
			}
		},
		ai: {
			threaten: 1.2,
		},
	},
	shanxi: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterCard: { color: "red", type: "basic" },
		filterTarget(card, player, target) {
			return target != player && target.countCards("he") && player.inRange(target);
		},
		check(card) {
			return 6 - get.value(card);
		},
		async content(event, trigger, player) {
			const { target } = event;
			const result = await player.discardPlayerCard(target, true).forResult();
			if (result.bool) {
				if (get.name(result.cards[0], result.cards[0].original == "h" ? player : false) == "shan") {
					await player.viewHandcards(target);
				} else {
					await target.viewHandcards(player);
				}
			}
		},
		ai: {
			order: 8,
			result: {
				target: -1,
			},
		},
	},
	fenxun: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		position: "he",
		filterTarget(card, player, target) {
			return target != player;
		},
		async content(event, trigger, player) {
			const { target } = event;
			player.markAuto("fenxun2", [target]);
			player.addTempSkill("fenxun2");
		},
		check(card) {
			if (card.name == "sha" && _status.event.player.countCards("h", "sha") <= 1) {
				return 0;
			}
			return 6 - get.value(card);
		},
		filterCard: true,
		ai: {
			order: 4,
			result: {
				player(player, target) {
					if (get.distance(player, target) <= 1) {
						return 0;
					}
					var hs = player.getCards("h", "shunshou");
					if (hs.length && player.canUse(hs[0], target, false)) {
						return 1;
					}
					var geteff = function (current) {
						return player.canUse("sha", current, false, true) && get.effect(current, { name: "sha" }, player, player) > 0;
					};
					if (player.hasSha() && geteff(target)) {
						var num = game.countPlayer(function (current) {
							return current != player && get.distance(player, current) <= 1 && geteff(current);
						});
						if (num == 0) {
							if (
								game.hasPlayer(function (current) {
									return player.canUse("sha", current) && geteff(current) && current != target;
								})
							) {
								return 1;
							}
						} else if (num == 1) {
							return 1;
						}
					}
					return 0;
				},
			},
		},
	},
	fenxun2: {
		mark: "character",
		onremove: true,
		intro: {
			content: "到$的距离视为1",
		},
		mod: {
			globalFrom(from, to) {
				if (from.getStorage("fenxun2").includes(to)) {
					return -Infinity;
				}
			},
		},
	},
	duanbing: {
		audio: 2,
		audioname2: { heqi: "duanbing_heqi" },
		trigger: { player: "useCard2" },
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			return game.hasPlayer(function (current) {
				return !event.targets.includes(current) && get.distance(player, current) <= 1 && player.canUse(event.card, current);
			});
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("duanbing"), "为" + get.translation(trigger.card) + "增加一个目标", function (card, player, target) {
					return !_status.event.sourcex.includes(target) && get.distance(player, target) <= 1 && player.canUse(_status.event.card, target);
				})
				.set("sourcex", trigger.targets)
				.set("ai", function (target) {
					var player = _status.event.player;
					return get.effect(target, _status.event.card, player, player);
				})
				.set("card", trigger.card)
				.forResult();
			if (result.bool) {
				if (!event.isMine() && !event.isOnline()) {
					await game.delayx();
				}
				event.target = result.targets[0];
			} else {
				event.finish();
				return;
			}
			player.logSkill("duanbing", event.target);
			trigger.targets.push(event.target);
		},
		ai: {
			effect: {
				player_use(card, player, target, current, isLink) {
					if (!isLink && card.name == "sha") {
						if (player._duanbingtmp) {
							return;
						}
						player._duanbingtmp = true;
						if (get.effect(target, card, player, player) <= 0) {
							delete player._duanbingtmp;
							return;
						}
						if (
							game.hasPlayer(function (current) {
								return current != target && get.distance(player, current) <= 1 && player.canUse(card, current) && get.effect(current, card, player, player) > 0;
							})
						) {
							delete player._duanbingtmp;
							return [1, 1];
						}
						delete player._duanbingtmp;
					}
				},
			},
		},
	},
	fuhan: {
		audio: 2,
		trigger: { player: "phaseBegin" },
		limited: true,
		skillAnimation: true,
		animationColor: "orange",
		filter(event, player) {
			return player.storage.fanghun2 > 0;
		},
		prompt(event, player) {
			var num = Math.max(2, player.storage.fanghun2 || 0);
			num = Math.min(num, 8);
			return get.prompt("fuhan") + "（体力上限：" + num + "）";
		},
		check(event, player) {
			var num = Math.max(2, player.storage.fanghun2 || 0);
			if (num == 1) {
				return false;
			}
			if (player.hp <= 1) {
				return true;
			}
			if (num == 2) {
				return false;
			}
			if (num == 3) {
				return player.hp < 3 && player.isMinHp();
			}
			return true;
		},
		async content(event, trigger, player) {
			let num = player.storage.fanghun;
			player.removeMark("fanghun", num);
			player.awakenSkill(event.name);
			num = Math.max(2, player.storage.fanghun2 || 0);
			let list;
			if (_status.characterlist) {
				list = [];
				for (let i = 0; i < _status.characterlist.length; i++) {
					var name = _status.characterlist[i];
					if (lib.character[name][1] == "shu") {
						list.push(name);
					}
				}
			} else if (_status.connectMode) {
				list = get.charactersOL(function (i) {
					return lib.character[i][1] != "shu";
				});
			} else {
				list = get.gainableCharacters(function (info) {
					return info[1] == "shu";
				});
			}
			var players = game.players.concat(game.dead);
			for (let i = 0; i < players.length; i++) {
				list.remove(players[i].name);
				list.remove(players[i].name1);
				list.remove(players[i].name2);
			}
			list.remove("zhaoyun");
			list.remove("re_zhaoyun");
			list.remove("ol_zhaoyun");
			const result = await player
				.chooseButton(true)
				.set("ai", function (button) {
					return get.rank(button.link, true) - lib.character[button.link][2];
				})
				.set("createDialog", ["将武将牌替换为一名角色", [list.randomGets(5), "character"]])
				.forResult();
			if (result?.links?.length) {
				num = Math.min(num, 8);
				await player.reinitCharacter(get.character(player.name2, 3).includes("fuhan") ? player.name2 : player.name1, result.links[0]);
				num = num - player.maxHp;
				await player[num > 0 ? "gainMaxHp" : "loseMaxHp"](Math.abs(num));
				await player.recover();
			}
		},
		ai: {
			combo: "fanghun",
		},
	},
	/*赵元帅扶汉样式美化（星语的任务喵）
	by taofendawang1105
	感谢星语做的联机适配，赞美星语喵！
	2026.2.26 正式改成grid布局*/
	refuhan: {
		audio: "fuhan",
		trigger: { player: "phaseZhunbeiBegin" },
		limited: true,
		skillAnimation: true,
		animationColor: "orange",
		filter(event, player) {
			return player.countMark("fanghun") > 0;
		},
		check: () => true,
		async content(event, trigger, player) {
			const num = player.countMark("fanghun");
			if (num) {
				await player.draw(num);
			}
			player.removeMark("fanghun", num);
			player.awakenSkill(event.name);
			let list;
			if (_status.characterlist) {
				list = [];
				for (let i = 0; i < _status.characterlist.length; i++) {
					const name = _status.characterlist[i];
					if (lib.character[name][1] == "shu") {
						list.push(name);
					}
				}
			} else if (_status.connectMode) {
				list = get.charactersOL(function (i) {
					return lib.character[i][1] != "shu";
				});
			} else {
				list = get.gainableCharacters(function (info) {
					return info[1] == "shu";
				});
			}
			const players = game.players.concat(game.dead);
			for (let i = 0; i < players.length; i++) {
				list.remove(players[i].name);
				list.remove(players[i].name1);
				list.remove(players[i].name2);
			}
			list.remove("zhaoyun");
			list.remove("re_zhaoyun");
			list.remove("ol_zhaoyun");
			list = list.randomGets(Math.max(4, game.countPlayer()));
			if (!list.length) {
				return;
			}
			let num2 = 0,
				skillMap = {};
			for (const i of list) {
				const skills = (lib.character[i][3] || []).filter(skill => {
					const info = get.info(skill);
					return info && !info.zhuSkill && !info.limited && !info.juexingji && !info.hiddenSkill && !info.charlotte && !info.dutySkill;
				});
				if (skills.length > num2) {
					num2 = skills.length;
				}
				skillMap[i] = skills;
			}
			if (num2 == 0) {
				return;
			}
			const result = await player
				.chooseButton(
					[
						[["扶汉：请选择获得至多两个技能"], "addNewRow"],
						[
							dialog => {
								const { list, skillMap } = get.event();
								//算出来需要多少列，最多八列
								const num = 8;
								const column = Math.min(list.length, num);
								if (column > 6) {
									dialog.css({
										width: "100%",
										left: 0,
									});
								}
								//重新创建一个容器，不然css之后会导致dialog.content内的其他元素也加入到布局中
								const contentx = ui.create.div(".content", dialog.content);
								contentx.css({
									display: "grid",
									gridTemplateColumns: `repeat(${column}, 1fr)`,
									width: "fit-content",
									margin: "auto",
								});
								//一个一个塞进去
								for (const i of list) {
									const div = ui.create.div(".buttons", contentx);
									const button = ui.create.button(i, "character", div);
									const skills = skillMap[i];
									//让角色和技能按钮水平居中垂直排列
									div.css({
										display: "flex",
										flexDirection: "column",
										alignItems: "center",
									});
									//角色因为不是可选按钮所以需要调整一下透明度
									button.style.setProperty("opacity", "1", "important");
									if (skills.length) {
										//创建技能按钮
										const buttons = ui.create.buttons(
											skills.map(i => [i, get.translation(i)]),
											"tdnodes",
											div
										);
										//丢进可选按钮中
										dialog.buttons = dialog.buttons.concat(buttons);
									} else {
										//鹿鹿的彩蛋
										setTimeout(() => {
											button.setBackground("sunce", "character");
											button.node.name.innerText = "蜀奸";
											button.node.name.dataset.nature = "wood";
										}, 824);
									}
								}
							},
							"handle",
						],
					],
					[1, 2],
					true
				)
				.set("list", list.slice())
				//.set("list2", list.slice().add("refuhan_kongwei"))
				//.set("num2", num2)
				.set("skillMap", skillMap)
				.set("ai", button => {
					const skill = button.link;
					return get.skillRank(skill, "inout");
				})
				.forResult();
			if (result?.links?.length) {
				await player.addSkills(result.links);
				/* game.broadcastAll(function (list) {
					game.expandSkills(list);
					for (const i of list) {
						var info = lib.skill[i];
						if (!info) {
							continue;
						}
						if (!info.audioname2) {
							info.audioname2 = {};
						}
						info.audioname2.dc_zhaoxiang = "fuhan";
					}
				}, result.links); */
			}
			if (player.isMinHp()) {
				await player.recover();
			}
		},
		ai: {
			combo: "refanghun",
		},
	},
	refanghun: {
		mod: {
			aiValue(player, card, num) {
				if (card.name != "sha" && card.name != "shan") {
					return;
				}
				var geti = function () {
					var cards = player.getCards("hs", function (card) {
						return card.name == "sha" || card.name == "shan";
					});
					if (cards.includes(card)) {
						return cards.indexOf(card);
					}
					return cards.length;
				};
				return Math.max(num, [7, 5, 5, 3][Math.min(geti(), 3)]);
			},
		},
		locked: false,
		audio: "fanghun",
		inherit: "fanghun",
		trigger: {
			player: "useCardToPlayered",
			target: "useCardToTargeted",
		},
	},
	fanghun: {
		hiddenCard(player, name) {
			if (!player.storage.fanghun || player.storage.fanghun <= 0) {
				return false;
			}
			if (name == "tao") {
				return player.countCards("hs", "jiu") > 0;
			}
			if (name == "jiu") {
				return player.countCards("hs", "tao") > 0;
			}
			return false;
		},
		audio: 2,
		marktext: "影",
		intro: {
			content: "mark",
			name: "梅影",
		},
		trigger: {
			source: "damageSource",
			player: "damageEnd",
		},
		forced: true,
		locked: false,
		filter(event) {
			return event.card && event.card.name == "sha";
		},
		async content(event, trigger, player) {
			player.addMark("fanghun", trigger.num || 1);
			player.addMark("fanghun2", trigger.num || 1, false);
		},
		derivation: "fanghun_sha",
		group: ["fanghun_sha", "fanghun_draw"],
		subSkill: {
			draw: {
				trigger: { player: ["useCardAfter", "respondAfter"] },
				forced: true,
				popup: false,
				filter(event) {
					return event.skill == "fanghun_sha" || event.skill == "fanghun_shan";
				},
				async content(event, trigger, player) {
					player.draw();
				},
			},
			sha: {
				audio: "fanghun",
				inherit: "ollongdan",
				enable: ["chooseToUse", "chooseToRespond"],
				prompt: "弃置一枚【梅影】标记，将杀当做闪，或将闪当做杀，或将桃当做酒，或将酒当做桃使用或打出",
				filter(event, player) {
					return player.hasMark("fanghun") && get.info("ollongdan").filter(event, player);
				},
				onrespond() {
					return this.onuse.apply(this, arguments);
				},
				onuse(result, player) {
					player.removeMark("fanghun", 1);
				},
				ai: {
					respondSha: true,
					respondShan: true,
					skillTagFilter(player, tag) {
						if (!player.hasMark("fanghun")) {
							return false;
						}
						return get.info("ollongdan").ai.skillTagFilter(player, tag);
					},
					order(item, player) {
						if (!player || !player.storage) {
							player = _status.event.player;
							if (!player || !player.storage) {
								return 0;
							}
							if (
								Object.keys(player.storage).some(i => {
									return typeof i == "string" && i.indexOf("fuhan") != -1;
								})
							) {
								return 4;
							}
							return 1;
						}
						const awakened = Object.keys(player.storage).some(i => typeof i == "string" && i.indexOf("fuhan") != -1);
						if (!awakened || !player.awakenedSkills.some(i => i.indexOf("fuhan"))) {
							if (player.countMark("fanghun") < 2 && player.getHp() > 1) {
								return 0;
							}
						}
						if (_status.event.type == "phase") {
							var max = 0;
							var list = ["sha", "tao", "jiu"];
							var map = { sha: "shan", tao: "jiu", jiu: "tao" };
							for (var i = 0; i < list.length; i++) {
								var name = list[i];
								if (player.countCards("hs", map[name]) > (name == "jiu" ? 1 : 0) && player.getUseValue({ name: name }) > 0) {
									var temp = get.order({ name: name });
									if (temp > max) {
										max = temp;
									}
								}
							}
							if (max > 0) {
								max += awakened ? 0.3 : -0.3;
							}
							return max;
						}
						return awakened ? 4 : 1;
					},
				},
			},
		},
	},
	yjixi: {
		derivation: "rewangzun",
		audio: "weidi",
		trigger: { player: "phaseAfter" },
		forced: true,
		filter(event, player) {
			if (player.phaseNumber < 3) {
				return false;
			}
			let num = 0;
			for (let i = player.actionHistory.length - 1; i >= 0; i--) {
				if (!player.actionHistory[i].isMe) {
					continue;
				}
				if (_status.globalHistory[i].changeHp.some(evt => evt.player == player && evt.getParent().name == "loseHp")) {
					return false;
				} else {
					num++;
					if (num >= 3) {
						break;
					}
				}
			}
			return true;
		},
		skillAnimation: true,
		animationColor: "gray",
		juexingji: true,
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await player.gainMaxHp();
			await player.recover();
			let str = "摸两张牌";
			const mode = get.mode();
			let choice = "选项一";
			const list = [];
			if (mode == "identity" || (mode == "versus" && _status.mode == "four")) {
				const zhu = get.zhu(player);
				if (zhu && zhu != player && zhu.skills) {
					list.addArray(zhu.skills.filter(skill => lib.skill[skill].zhuSkill));
				}
				if (list.length) {
					str += "并获得技能" + get.translation(list);
					event.list = list;
					choice = "选项二";
				}
			}
			const result = await player
				.chooseControl()
				.set("choiceList", ["获得技能〖妄尊〗", str])
				.set("choice", choice)
				.set("ai", () => _status.event.choice)
				.forResult();
			if (result?.control == "选项一") {
				player.addSkills("rewangzun");
			} else if (result?.control == "选项二") {
				await player.draw(2);
				if (list.length) {
					await player.addSkills(list);
					game.broadcastAll(function (list) {
						game.expandSkills(list);
						for (const skill of list) {
							const info = lib.skill[skill];
							if (!info) {
								continue;
							}
							if (!info.audioname2) {
								info.audioname2 = {};
							}
							info.audioname2.old_yuanshu = "weidi";
						}
					}, list);
				}
			}
		},
	},
	xinyongsi: {
		audio: "yongsi",
		group: ["xinyongsi1", "xinyongsi2"],
		locked: true,
	},
	xinyongsi1: {
		audio: "yongsi1",
		trigger: { player: "phaseDrawBegin1" },
		forced: true,
		sourceSkill: "xinyongsi",
		filter(event, player) {
			return !event.numFixed;
		},
		async content(event, trigger, player) {
			player.draw(game.countGroup());
			trigger.changeToZero();
		},
	},
	xinyongsi2: {
		audio: "yongsi2",
		trigger: { player: "phaseDiscardBegin" },
		forced: true,
		sourceSkill: "xinyongsi",
		check() {
			return false;
		},
		async content(event, trigger, player) {
			const next = player.chooseToDiscard("he", "庸肆").set("prompt2", "弃置一张牌，或取消并失去1点体力");
			next.ai = function (card) {
				return 8 - get.value(card);
			};
			const result = await next.forResult();
			if (!result.bool) {
				await player.loseHp();
			}
		},
	},
	
	
	xiahui2: {
		mark: true,
		intro: {
			content: "不能使用、打出或弃置得到的黑色牌",
		},
		mod: {
			cardDiscardable(card, player) {
				if (card.hasGaintag("xiahui")) {
					return false;
				}
			},
			cardEnabled2(card, player) {
				if (get.itemtype(card) == "card" && card.hasGaintag("xiahui")) {
					return false;
				}
			},
		},
		trigger: { player: "changeHp" },
		forced: true,
		popup: false,
		charlotte: true,
		sourceSkill: "xiahui",
		filter(event) {
			return event.changedHp < 0;
		},
		async content(event, trigger, player) {
			player.removeSkill("xiahui2");
		},
		onremove(player) {
			player.removeGaintag("xiahui");
		},
	},
	
	shanjia2: {
		trigger: { player: "useCard" },
		silent: true,
		sourceSkill: "shanjia",
		filter(event, player) {
			return get.type(event.card) == "equip";
		},
		async content(event, trigger, player) {
			lib.skill.shanjia.sync(player);
		},
	},
	zhanyi: {
		enable: "phaseUse",
		usable: 1,
		audio: 2,
		filterCard: true,
		position: "he",
		check(card) {
			var player = _status.event.player;
			if (player.hp < 3) {
				return 0;
			}
			var type = get.type(card, "trick");
			if (type == "trick") {
				return 6 - get.value(card);
			} else if (type == "equip") {
				if (
					player.hasSha() &&
					game.hasPlayer(function (current) {
						return player.canUse("sha", current) && get.attitude(player, current) < 0 && get.effect(current, { name: "sha" }, player, player) > 0;
					})
				) {
					return 6 - get.value(card);
				}
			}
			return 0;
		},
		async content(event, trigger, player) {
			const { cards } = event;
			player.loseHp();
			switch (get.type(cards[0], "trick")) {
				case "basic":
					player.addTempSkill("zhanyi_basic");
					break;
				case "equip":
					player.addTempSkill("zhanyi_equip");
					break;
				case "trick":
					player.addTempSkill("zhanyi_trick");
					player.draw(2);
					break;
			}
		},
		ai: {
			order: 9.1,
			result: {
				player: 1,
			},
		},
	},
	zhanyi_basic: {
		group: ["zhanyi_basic_sha", "zhanyi_basic_jiu", "zhanyi_basic_tao"],
		sourceSkill: "zhanyi",
	},
	zhanyi_basic_tao: {
		enable: "chooseToUse",
		filterCard: { type: "basic" },
		viewAs: { name: "tao" },
		sourceSkill: "zhanyi",
		viewAsFilter(player) {
			if (!player.countCards("h", { type: "basic" })) {
				return false;
			}
		},
		prompt: "将一张基本牌当桃使用",
		check(card) {
			return 8 - get.value(card);
		},
		ai: {
			skillTagFilter(player) {
				if (!player.countCards("h", { type: "basic" })) {
					return false;
				}
			},
			save: true,
		},
	},
	zhanyi_basic_sha: {
		enable: "chooseToUse",
		filterCard: { type: "basic" },
		viewAs: { name: "sha" },
		sourceSkill: "zhanyi",
		viewAsFilter(player) {
			if (!player.countCards("h", { type: "basic" })) {
				return false;
			}
		},
		prompt: "将一张基本牌当杀使用",
		check(card) {
			return 4 - get.value(card);
		},
		ai: {
			skillTagFilter(player) {
				if (!player.countCards("h", { type: "basic" })) {
					return false;
				}
			},
			respondSha: true,
		},
	},
	zhanyi_basic_jiu: {
		enable: "chooseToUse",
		filterCard: { type: "basic" },
		viewAs: { name: "jiu" },
		sourceSkill: "zhanyi",
		viewAsFilter(player) {
			if (!player.countCards("h", { type: "basic" })) {
				return false;
			}
		},
		prompt: "将一张基本牌当酒使用",
		check(card) {
			if (_status.event.type == "dying") {
				return 1;
			}
			return 4 - get.value(card);
		},
		ai: {
			skillTagFilter(player) {
				return player.countCards("h", { type: "basic" }) > 0 && player.hp <= 0;
			},
			save: true,
		},
	},
	zhanyi_equip: {
		trigger: { player: "shaBegin" },
		forced: true,
		sourceSkill: "zhanyi",
		filter(event, player) {
			return event.target.countCards("he") > 0;
		},
		check(event, player) {
			return get.attitude(player, event.target) < 0;
		},
		async content(event, trigger, player) {
			trigger.target.chooseToDiscard({ position: "he", forced: true, selectCard: 2 });
		},
	},
	zhanyi_trick: {
		mod: {
			targetInRange() {
				return true;
			},
		},
	},
	dingpan: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(target => lib.skill.dingpan.filterTarget(null, player, target));
		},
		filterTarget(card, player, target) {
			return target.countCards("e") > 0;
		},
		usable(skill, player) {
			let num,
				mode = get.mode();
			if (mode == "identity" || mode == "doudizhu") {
				if (mode == "identity" && _status.mode == "purple") {
					num = player.getEnemies().length;
				} else {
					num = get.population("fan");
				}
			} else if (mode == "versus") {
				if (!_status.mode || _status.mode != "two") {
					num = player.getEnemies().length;
				} else {
					const target = game.findPlayer(x => {
						return !game.hasPlayer(y => {
							return x != y && y.getFriends().length > x.getFriends().length;
						});
					});
					num = target ? target.getFriends(true).length : 1;
				}
			} else {
				num = 1;
			}
			return num;
		},
		async content(event, trigger, player) {
			const { target } = event;
			await target.draw();
			let goon = get.damageEffect(target, player, target) >= 0;
			if (!goon && target.hp >= 4 && get.attitude(player, target) < 0) {
				const es = target.getCards("e");
				for (let i = 0; i < es.length; i++) {
					if (get.equipValue(es[i], target) >= 8) {
						goon = true;
						break;
					}
				}
			}
			const result = await target
				.chooseControl(function () {
					if (_status.event.goon) {
						return "选项二";
					}
					return "选项一";
				})
				.set("goon", goon)
				.set("prompt", "定叛")
				.set("choiceList", ["令" + get.translation(player) + "弃置你装备区里的一张牌", "获得你装备区内的所有牌并受到1点伤害"])
				.forResult();
			if (result.control == "选项一") {
				await player.discardPlayerCard(target, true, "e");
				event.finish();
				return;
			}
			await target.gain(target.getCards("e"), "gain2");
			await game.delay(0.5);
			await target.damage();
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					if (get.damageEffect(target, player, target) >= 0) {
						return 2;
					}
					var att = get.attitude(player, target);
					if (att == 0) {
						return 0;
					}
					var es = target.getCards("e");
					if (att > 0 && (target.countCards("h") > 2 || target.needsToDiscard(1))) {
						return 0;
					}
					if (es.length == 1 && att > 0) {
						return 0;
					}
					for (var i = 0; i < es.length; i++) {
						var val = get.equipValue(es[i], target);
						if (val <= 4) {
							if (att > 0) {
								return 1;
							}
						} else if (val >= 7) {
							if (att < 0) {
								return -1;
							}
						}
					}
					return 0;
				},
			},
		},
	},
	hongde: {
		audio: 2,
		trigger: {
			player: ["loseAfter", "gainAfter"],
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		direct: true,
		filter(event, player) {
			var num = event.getl(player).cards2.length;
			if (event.getg) {
				num = Math.max(num, event.getg(player).length);
			}
			return num > 1;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("hongde"), "令一名其他角色摸一张牌", function (card, player, target) {
					return target != player;
				})
				.set("ai", function (target) {
					return get.attitude(get.player(), target);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("hongde", result.targets);
				await result.targets[0].draw();
			}
		},
	},
	ziyuan: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterCard(card) {
			var num = 0;
			for (var i = 0; i < ui.selected.cards.length; i++) {
				num += get.number(ui.selected.cards[i]);
			}
			return get.number(card) + num <= 13;
		},
		complexCard: true,
		selectCard() {
			var num = 0;
			for (var i = 0; i < ui.selected.cards.length; i++) {
				num += get.number(ui.selected.cards[i]);
			}
			if (num == 13) {
				return ui.selected.cards.length;
			}
			return ui.selected.cards.length + 2;
		},
		discard: false,
		lose: false,
		delay: false,
		filterTarget(card, player, target) {
			return player != target;
		},
		check(card) {
			var num = 0;
			for (var i = 0; i < ui.selected.cards.length; i++) {
				num += get.number(ui.selected.cards[i]);
			}
			if (num + get.number(card) == 13) {
				return 9 - get.value(card);
			}
			if (ui.selected.cards.length == 0) {
				var cards = _status.event.player.getCards("h");
				for (var i = 0; i < cards.length; i++) {
					for (var j = i + 1; j < cards.length; j++) {
						if (cards[i].number + cards[j].number == 13) {
							if (cards[i] == card || cards[j] == card) {
								return 8.5 - get.value(card);
							}
						}
					}
				}
			}
			return 0;
		},
		async content(event, trigger, player) {
			const { cards, target } = event;
			player.give(cards, target, "give");
			target.recover();
		},
		ai: {
			order(skill, player) {
				if (
					game.hasPlayer(function (current) {
						return current.hp < current.maxHp && current != player && get.recoverEffect(current, player, player) > 0;
					})
				) {
					return 10;
				}
				return 1;
			},
			result: {
				player(player, target) {
					if (get.attitude(player, target) < 0) {
						return -1;
					}
					var eff = get.recoverEffect(target, player, player);
					if (eff < 0) {
						return 0;
					}
					if (eff > 0) {
						if (target.hp == 1) {
							return 3;
						}
						return 2;
					}
					if (player.needsToDiscard()) {
						return 1;
					}
					return 0;
				},
			},
			threaten: 1.3,
		},
	},
	jugu: {
		audio: 2,
		mod: {
			maxHandcard(player, num) {
				return num + player.maxHp;
			},
		},
		trigger: { global: "phaseBefore", player: "enterGame" },
		forced: true,
		filter(event, player) {
			return event.name != "phase" || game.phaseNumber == 0;
		},
		async content(event, trigger, player) {
			player.draw(player.maxHp);
		},
	},
	tuifeng: {
		audio: 2,
		trigger: { player: "damageEnd" },
		direct: true,
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCard(get.prompt2("tuifeng"), "he", [1, trigger.num])
				.set("ai", function (card) {
					if (card.name == "du") {
						return 20;
					}
					return 7 - get.useful(card);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("tuifeng");
				const next = player.addToExpansion(result.cards, player, "give");
				next.gaintag.add("tuifeng");
				await next;
			}
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		marktext: "锋",
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		group: "tuifeng2",
		ai: {
			threaten: 0.8,
			maixie: true,
			maixie_hp: true,
			notemp: true,
		},
	},
	tuifeng2: {
		audio: "tuifeng",
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		sourceSkill: "tuifeng",
		filter(event, player) {
			return player.getExpansions("tuifeng").length > 0;
		},
		async content(event, trigger, player) {
			const cards = player.getExpansions("tuifeng");
			player.draw(2 * cards.length);
			player.addTempSkill("tuifeng3");
			player.addMark("tuifeng3", cards.length, false);
			player.loseToDiscardpile({ cards });
		},
	},
	tuifeng3: {
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + player.countMark("tuifeng3");
				}
			},
		},
		onremove: true,
		charlotte: true,
	},
	weidi: {
		available(mode) {
			return mode == "identity" || (mode == "versus" && _status.mode == "four");
		},
		init(player) {
			const list = [];
			const zhu = get.zhu(player);
			if (zhu && zhu != player && zhu.skills) {
				for (var i = 0; i < zhu.skills.length; i++) {
					if (lib.skill[zhu.skills[i]] && lib.skill[zhu.skills[i]].zhuSkill) {
						list.push(zhu.skills[i]);
					}
				}
			}
			player.addAdditionalSkill("weidi", list);
			game.broadcastAll(function (list) {
				game.expandSkills(list);
				for (var i of list) {
					var info = lib.skill[i];
					if (!info) {
						continue;
					}
					if (!info.audioname2) {
						info.audioname2 = {};
					}
					info.audioname2.yuanshu = "weidi";
				}
			}, list);
		},
		trigger: { global: ["gameStart", "changeSkillsAfter"] },
		forced: true,
		audio: 2,
		filter(event, player) {
			const mode = get.mode();
			if (mode != "identity" && (mode != "versus" || _status.mode != "four")) {
				return false;
			}
			const zhu = get.zhu(player);
			if (!zhu || zhu == player) {
				return false;
			}
			if (event.name == "gameStart") {
				return true;
			}
			return (
				event.player == zhu &&
				(event.addSkill.some(skill => {
					return lib.skill[skill] && lib.skill[skill].zhuSkill;
				}) ||
					event.addSkill.some(skill => {
						return lib.skill[skill] && lib.skill[skill].zhuSkill;
					}))
			);
		},
		async content(event, trigger, player) {
			lib.skill.weidi.init(player);
		},
	},
	zhenlue: {
		trigger: { player: "useCard" },
		forced: true,
		filter(event) {
			return get.type(event.card) == "trick";
		},
		async content(event, trigger, player) {
			trigger.nowuxie = true;
		},
		mod: {
			targetEnabled(card, player, target) {
				if (get.type(card) == "delay") {
					return false;
				}
			},
		},
	},
	jianshu: {
		audio: 2,
		limited: true,
		enable: "phaseUse",
		animationColor: "thunder",
		skillAnimation: "epic",
		filter(event, player) {
			return player.countCards("h", { color: "black" }) > 0;
		},
		filterTarget(card, player, target) {
			if (target == player) {
				return false;
			}
			if (ui.selected.targets.length) {
				return ui.selected.targets[0] != target && !ui.selected.targets[0].hasSkillTag("noCompareSource") && target.countCards("h") && !target.hasSkillTag("noCompareTarget");
			}
			return true;
		},
		filterCard: { color: "black" },
		mark: true,
		discard: false,
		lose: false,
		delay: false,
		check(card) {
			if (_status.event.player.hp == 1) {
				return 8 - get.value(card);
			}
			return 6 - get.value(card);
		},
		selectTarget: 2,
		multitarget: true,
		async content(event, trigger, player) {
			const { cards, targets } = event;
			player.awakenSkill(event.name);
			player.storage.jianshu = true;
			await player.give(cards, targets[0], "give");
			if (!targets[0].canCompare(targets[1])) {
				event.finish();
				return;
			}
			const result = await targets[0].chooseToCompare(targets[1]).forResult();
			if (result.bool) {
				await targets[0].chooseToDiscard("he", 2, true);
				await targets[1].loseHp();
			} else if (result.tie) {
				await targets[0].loseHp();
				await targets[1].loseHp();
			} else {
				await targets[1].chooseToDiscard("he", 2, true);
				await targets[0].loseHp();
			}
		},
		ai: {
			expose: 0.4,
			order: 4,
			result: {
				target(player, target) {
					if (player.hasUnknown()) {
						return 0;
					}
					if (ui.selected.targets.length) {
						return -1;
					}
					return -0.5;
				},
			},
		},
	},
	yongdi: {
		audio: 2,
		audioname: ["xinping"],
		limited: true,
		trigger: { player: "phaseBegin" },
		animationColor: "thunder",
		skillAnimation: "legend",
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), (card, player, target) => {
					if (player === target) {
						return false;
					}
					return target.hasSex("male") || target.name == "key_yuri";
				})
				.set("ai", target => {
					if (!_status.event.goon) {
						return 0;
					}
					let player = _status.event.player;
					let att = get.attitude(player, target);
					if (att <= 1) {
						return 0;
					}
					let mode = get.mode();
					if (mode == "identity" || (mode == "versus" && (_status.mode == "four" || _status.mode == "guandu"))) {
						if (
							target.getStockSkills(true, true).some(i => {
								if (target.hasSkill(i)) {
									return false;
								}
								let info = get.info(i);
								return info && info.zhuSkill;
							})
						) {
							return att * 2;
						}
					}
					return att;
				})
				.set("goon", !player.hasUnknown(Math.round(game.players.length / 4 - 0.2)))
				.forResult();
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			let target = event.targets[0],
				mode = get.mode();
			if (mode !== "identity" || player.identity !== "nei") {
				player.addExpose(0.25);
			}
			target.gainMaxHp();
			target.recover();
			let skills = target.getStockSkills(true, true).filter(skill => {
				if (target.hasSkill(skill)) {
					return false;
				}
				let info = get.info(skill);
				return info && info.zhuSkill;
			});
			if (skills.length) {
				target.addSkills(skills);
			}
		},
	},
	regushe: {
		audio: "gushe",
		enable: "phaseUse",
		filterTarget(card, player, target) {
			return player.canCompare(target);
		},
		selectTarget: [1, 3],
		filter(event, player) {
			return player.countMark("regushe") + player.countMark("regushe2") < 7 && player.countCards("h") > 0;
		},
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			player.addTempSkill("regushe2");
			const { targets } = event;
			const next = player.chooseToCompare(targets);
			next.callback = lib.skill.regushe.callback;
			await next;
		},
		intro: {
			name: "饶舌",
			content: "mark",
		},
		async callback(event, trigger, player) {
			const { target } = event;
			if (event.winner !== player) {
				target.chat(lib.skill.gushe.chat[player.countMark("regushe")]);
				await game.delay();
				player.addMark("regushe", 1);
				if (player.countMark("regushe") >= 7) {
					await player.die();
				}
			} else {
				player.addMark("regushe2", 1, false);
			}
			if (event.winner !== player) {
				const result = await player
					.chooseToDiscard("he", "弃置一张牌，或摸一张牌")
					.set("ai", function () {
						return -1;
					})
					.forResult();
				if (!result.bool) {
					await player.draw();
				}
			}
			if (event.winner !== target) {
				const result2 = await target
					.chooseToDiscard("he", "弃置一张牌，或令" + get.translation(player) + "摸一张牌")
					.set("ai", function (card) {
						if (_status.event.goon) {
							return 6 - get.value(card);
						}
						return 0;
					})
					.set("goon", get.attitude(target, player) < 0)
					.forResult();
				if (!result2.bool) {
					await player.draw();
				}
			}
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					var num = ui.selected.targets.length + 1;
					if (num + player.countMark("regushe") <= 6) {
						return -1;
					}
					var hs = player.getCards("h");
					for (var i = 0; i < hs.length; i++) {
						if (get.value(hs[i]) <= 6) {
							switch (hs[i].number) {
								case 13:
									return -1;
								case 12:
									if (player.countMark("regushe") + num <= 8) {
										return -1;
									}
									break;
								case 11:
									if (player.countMark("regushe") + num <= 7) {
										return -1;
									}
									break;
								default:
									if (hs[i].number > 5 && player.countMark("regushe") + num <= 6) {
										return -1;
									}
							}
						}
					}
					return 0;
				},
			},
		},
		marktext: "饶",
	},
	regushe2: {
		charlotte: true,
		onremove: true,
	},
	rejici: {
		audio: "jici",
		trigger: {
			player: "compare",
			target: "compare",
		},
		forced: true,
		filter(event, player) {
			// if(player!=event.target&&event.iwhile) return false;
			return (player == event.player ? event.num1 : event.num2) <= player.countMark("regushe");
		},
		async content(event, trigger, player) {
			if (player === trigger.target || !trigger.iwhile) {
				trigger[player === trigger.player ? "num1" : "num2"] += player.countMark("regushe");
				game.log(player, `的拼点牌点数+${player.countMark("regushe")}`);
			}
			game.delayx();
			// var cards=[trigger.card1];
			// if(trigger.cardlist) cards.addArray(trigger.cardlist);
			// else cards.push(trigger.card2);
			// cards.sort(function(a,b){
			// 	return get.number(b)-get.number(a);
			// });
			// var num=get.number(cards[0]);
			// for(var i=1;i<cards.length;i++){
			// 	if(get.number(cards[i])<num){
			// 		cards.splice(i);
			// 		break;
			// 	}
			// }
			// cards=cards.filterInD();
			let cards = [];
			if (trigger.num1 > trigger.num2) {
				cards.push(trigger.card1);
			}
			if (trigger.num1 < trigger.num2) {
				cards.push(trigger.card2);
			}
			cards = cards.filterInD();
			if (cards.length) {
				player.gain({ cards, animate: "gain2" });
			}
		},
		group: "rejici2",
		ai: {
			combo: "regushe",
		},
	},
	rejici2: {
		audio: "jici",
		trigger: { player: "die" },
		forced: true,
		forceDie: true,
		skillAnimation: true,
		animationColor: "water",
		sourceSkill: "rejici",
		filter(event, player) {
			return event.source && event.source.isIn();
		},
		logTarget: "source",
		async content(event, trigger, player) {
			const num = 7 - player.countMark("regushe");
			if (num > 0) {
				trigger.source.chooseToDiscard({ selectCard: num, forced: true, position: "he" });
			}
			trigger.source.loseHp();
		},
	},
	gushe: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return player.canCompare(target);
		},
		selectTarget: [1, 3],
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const { targets } = event;
			const next = player.chooseToCompare(targets);
			next.callback = lib.skill.gushe.callback;
			await next;
		},
		intro: {
			name: "饶舌",
			content: "mark",
		},
		chat: ["粗鄙之语", "天地不容", "谄谀之臣", "皓首匹夫，苍髯老贼", "二臣贼子", "断脊之犬", "我从未见过有如此厚颜无耻之人！"],
		async callback(event, trigger, player) {
			const { target } = event;
			if (event.winner !== player) {
				target.chat(lib.skill.gushe.chat[player.countMark("gushe")]);
				await game.delay();
				player.addMark("gushe", 1);
				if (player.countMark("gushe") >= 7) {
					await player.die();
				}
			}
			if (event.winner !== player) {
				const result = await player
					.chooseToDiscard("he", "弃置一张牌，或摸一张牌")
					.set("ai", function () {
						return -1;
					})
					.forResult();
				if (!result.bool) {
					await player.draw();
				}
			}
			if (event.winner !== target) {
				const result2 = await target
					.chooseToDiscard("he", "弃置一张牌，或令" + get.translation(player) + "摸一张牌")
					.set("ai", function (card) {
						if (_status.event.goon) {
							return 6 - get.value(card);
						}
						return 0;
					})
					.set("goon", get.attitude(target, player) < 0)
					.forResult();
				if (!result2.bool) {
					await player.draw();
				}
			}
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					var num = ui.selected.targets.length + 1;
					if (num > 3) {
						num = 3;
					}
					var hs = player.getCards("h");
					for (var i = 0; i < hs.length; i++) {
						if (get.value(hs[i]) <= 6) {
							switch (hs[i].number) {
								case 13:
									return -1;
								case 12:
									if (player.countMark("gushe") + num <= 8) {
										return -1;
									}
									break;
								case 11:
									if (player.countMark("gushe") + num <= 7) {
										return -1;
									}
									break;
								default:
									if (hs[i].number > 5 && player.countMark("gushe") + num <= 6) {
										return -1;
									}
							}
						}
					}
					return 0;
				},
			},
		},
	},
	jici: {
		audio: 2,
		trigger: { player: "compare" },
		filter(event, player) {
			return event.getParent().name == "gushe" && !event.iwhile && event.num1 <= player.countMark("gushe");
		},
		async content(event, trigger, player) {
			if (trigger.num1 < player.countMark("gushe")) {
				trigger.num1 += player.countMark("gushe");
			} else {
				player.getStat().skill.gushe--;
			}
		},
		ai: {
			combo: "gushe",
		},
	},
	juesi: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return player.hasCard(card => get.info("juesi").filterCard(card, player), "h") && game.hasPlayer(current => get.info("juesi").filterTarget(null, player, current));
		},
		filterTarget(card, player, target) {
			return target != player && target.countCards("he") > 0 && player.inRange(target);
		},
		filterCard(card, player) {
			return get.name(card) == "sha" && lib.filter.cardDiscardable(card, player, "juesi");
		},
		async content(event, trigger, player) {
			const { target } = event;
			const juedou = get.autoViewAs({ name: "juedou", isCard: true });
			if (!target.countDiscardableCards(target, "he")) {
				return;
			}
			const result = await target.chooseToDiscard("he", true).forResult();
			if (target.hp >= player.hp && result?.cards?.length && result.cards[0].name != "sha" && player.canUse(juedou, target)) {
				await player.useCard(juedou, target);
			}
		},
		ai: {
			order: 2,
			result: {
				target(player, target) {
					if (get.effect(target, { name: "juedou" }, player, player) <= 0) {
						return 0;
					}
					if (target.hp < player.hp) {
						if (player.countCards("h") > player.hp) {
							return -0.1;
						}
						return 0;
					}
					var hs1 = target.getCards("h", "sha");
					var hs2 = player.getCards("h", "sha");
					if (hs1.length > hs2.length) {
						return 0;
					}
					var hsx = target.getCards("h");
					if (hsx.length > 2 && hs2.length <= 1 && hsx[0].number < 6) {
						return 0;
					}
					if (hsx.length > 3 && hs2.length <= 1) {
						return 0;
					}
					if (hs1.length > hs2.length - 1 && hs1.length > 0 && (hs2.length <= 1 || hs1[0].number > hs2[0].number)) {
						return 0;
					}
					return -1;
				},
			},
		},
	},
	
	shefu2: {
		trigger: { global: ["useCard"] },
		//priority:15,
		audio: "shefu",
		sourceSkill: "shefu",
		filter(event, player) {
			if (_status.currentPhase == player || event.player == player || event.all_excluded) {
				return false;
			}
			return (
				player.storage.shefu2 &&
				player.storage.shefu2.includes(event.card.name) &&
				event.player.getHistory("lose", function (evt) {
					return (evt.relatedEvent || evt.getParent()) == event && evt.hs && evt.hs.length == event.cards.length;
				}).length
			);
		},
		direct: true,
		async content(event, trigger, player) {
			let effect = 0;
			if (trigger.card.name == "wuxie" || trigger.card.name == "shan") {
				if (get.attitude(player, trigger.player) < -1) {
					effect = -1;
				}
			} else if (trigger.targets && trigger.targets.length) {
				for (let i = 0; i < trigger.targets.length; i++) {
					effect += get.effect(trigger.targets[i], trigger.card, trigger.player, player);
				}
			}
			let str = "设伏：是否令" + get.translation(trigger.player);
			if (trigger.targets && trigger.targets.length) {
				str += "对" + get.translation(trigger.targets);
			}
			str += "使用的" + get.translation(trigger.card) + "失效？";
			const next = player.chooseBool(str, function () {
				var player = _status.event.player;
				var trigger = _status.event.getTrigger();
				if (_status.event.effect < 0) {
					if (trigger.card.name == "sha") {
						var target = trigger.targets[0];
						if (target == player) {
							return !player.countCards("h", "shan");
						} else {
							return target.hp == 1 || (target.countCards("h") <= 2 && target.hp <= 2);
						}
					} else {
						return true;
					}
				}
				return false;
			});
			next.set("effect", effect);
			const result = await next.forResult();
			if (result.bool) {
				player.logSkill("shefu", trigger.player);
				const index = player.storage.shefu2.indexOf(trigger.card.name);
				let loseNext;
				if (index != -1) {
					const card = player.storage.shefu[index];
					loseNext = player.loseToDiscardpile(card);
					player.storage.shefu.splice(index, 1);
					player.storage.shefu2.splice(index, 1);
					if (player.storage.shefu.length == 0) {
						player.unmarkSkill("shefu");
					} else {
						player.syncStorage("shefu");
						player.markSkill("shefu");
						if (player.isOnline2()) {
							player.send(function (storage) {
								game.me.storage.shefu2 = storage;
							}, player.storage.shefu2);
						}
					}
				}
				trigger.targets.length = 0;
				trigger.all_excluded = true;
				if (trigger.player == _status.currentPhase) {
					trigger.player.addTempSkill("baiban");
				}
				if (loseNext) {
					await loseNext;
				}
			}
		},
		ai: {
			threaten: 1.8,
			expose: 0.3,
		},
	},
	
	jili: {
		audio: 2,
		trigger: {
			global: "useCardToTarget",
		},
		forced: true,
		check(event, player) {
			return get.effect(player, event.card, event.player, player) > 0;
		},
		filter(event, player) {
			if (get.color(event.card) != "red") {
				return false;
			}
			if (!event.targets) {
				return false;
			}
			if (event.player == player) {
				return false;
			}
			if (event.targets.includes(player)) {
				return false;
			}
			if (get.info(event.card).multitarget) {
				return false;
			}
			var type = get.type(event.card);
			if (type != "basic" && type != "trick") {
				return false;
			}
			if (lib.filter.targetEnabled2(event.card, event.player, player)) {
				for (var i = 0; i < event.targets.length; i++) {
					if (get.distance(event.targets[i], player) <= 1) {
						return true;
					}
				}
			}
			return false;
		},
		autodelay: true,
		async content(event, trigger, player) {
			trigger.getParent().targets.add(player);
			trigger.player.line(player, "green");
		},
	},
	zhidao: {
		audio: 2,
		mod: {
			aiOrder(player, card, num) {
				if (num > 0 && !player.hasSkill("zhidao2") && !get.tag(card, "damage") && (!lib.filter.targetEnabled(card, player, player) || get.effect(player, card, player) <= 0)) {
					return num + 10;
				}
			},
		},
		trigger: { source: "damageSource" },
		filter(event, player) {
			if (event._notrigger.includes(event.player)) {
				return false;
			}
			return player.isPhaseUsing() && event.player.isIn() && event.player.countCards("hej") > 0 && event.player != player && !player.hasSkill("zhidao2");
		},
		forced: true,
		async content(event, trigger, player) {
			let num = 0;
			if (trigger.player.hasCards("h")) {
				num++;
			}
			if (trigger.player.hasCards("e")) {
				num++;
			}
			if (trigger.player.hasCards("j")) {
				num++;
			}
			if (num) {
				player.gainPlayerCard({
					target: trigger.player,
					selectButton: num,
					position: "hej",
					forced: true,
					filterButton: button => {
						for (const selected of ui.selected.buttons) {
							if (get.position(button.link) === get.position(selected.link)) {
								return false;
							}
						}
						return true;
					},
				});
			}
			player.addTempSkill("zhidao2");
		},
	},
	zhidao2: {
		mod: {
			playerEnabled(card, player, target) {
				if (player != target) {
					return false;
				}
			},
		},
	},
	luanzhan: {
		mod: {
			selectTarget(card, player, range) {
				if (!player.storage.luanzhan) {
					return;
				}
				if (range[1] == -1) {
					return;
				}
				if (card.name == "sha") {
					range[1] += player.storage.luanzhan;
				}
				if (get.color(card) == "black" && get.type(card) == "trick") {
					var info = get.info(card);
					if (info.multitarget) {
						return false;
					}
					range[1] += player.storage.luanzhan;
				}
			},
		},
		trigger: { source: "damageSource" },
		audio: 2,
		forced: true,
		mark: true,
		intro: {
			content(storage) {
				return "可以额外指定" + storage + "个目标";
			},
		},
		init(player) {
			player.storage.luanzhan = 0;
		},
		init2(player) {
			player.markSkill("luanzhan");
		},
		async content(event, trigger, player) {
			if (typeof player.storage.luanzhan === "number") {
				player.storage.luanzhan += trigger.num;
			} else {
				player.storage.luanzhan = trigger.num;
			}
			if (player.hasSkill("luanzhan")) {
				player.markSkill("luanzhan");
			}
		},
		group: "luanzhan_cancel",
		subSkill: {
			cancel: {
				audio: "luanzhan",
				trigger: { player: "useCard" },
				forced: true,
				filter(event, player) {
					if (!player.storage.luanzhan) {
						return false;
					}
					var check = false;
					var card = event.card;
					if (card.name == "sha") {
						check = true;
					} else if (get.color(card) == "black" && get.type(card) == "trick") {
						var info = get.info(card);
						if (!info.multitarget) {
							check = true;
							if (info.selectTarget == -1) {
								check = false;
							} else if (Array.isArray(info.selectTarget) && info.selectTarget[1] == -1) {
								check = false;
							}
						}
					}
					if (check && event.targets && event.targets.length < player.storage.luanzhan) {
						return true;
					}
					return false;
				},
				async content(event, trigger, player) {
					player.storage.luanzhan = 0;
					player.markSkill("luanzhan");
				},
			},
		},
	},
	xinzhengnan: {
		audio: "zhengnan",
		trigger: { global: "dying" },
		frequent: true,
		filter(event, player) {
			return !player.storage.xinzhengnan || !player.storage.xinzhengnan.includes(event.player);
		},
		async content(event, trigger, player) {
			if (!player.storage.xinzhengnan) {
				player.storage.xinzhengnan = [];
			}
			player.storage.xinzhengnan.add(trigger.player);
			player.storage.xinzhengnan.sortBySeat();
			player.markSkill("xinzhengnan");
			const recoverNext = player.recover();
			const list = [];
			if (!player.hasSkill("new_rewusheng")) {
				list.push("new_rewusheng");
			}
			if (!player.hasSkill("xindangxian")) {
				list.push("xindangxian");
			}
			if (!player.hasSkill("rezhiman")) {
				list.push("rezhiman");
			}
			if (list.length) {
				const drawNext = player.draw();
				event.list = list;
				await recoverNext;
				await drawNext;
			} else {
				const draw3Next = player.draw(3);
				event.finish();
				await recoverNext;
				await draw3Next;
				return;
			}
			let result;
			if (event.list.length == 1) {
				result = { control: event.list[0] };
			} else {
				result = await player
					.chooseControl(event.list)
					.set("prompt", "征南：选择获得下列技能中的一个")
					.set("ai", function () {
						if (event.list.includes("xindangxian")) {
							return "xindangxian";
						}
						return 0;
					})
					.forResult();
			}
			if (result.control == "xindangxian") {
				player.storage.xinfuli = true;
			}
			player.addSkills(result.control);
		},
		ai: { threaten: 2.5 },
		intro: {
			content: "已因$发动过技能",
		},
		derivation: ["new_rewusheng", "xindangxian", "rezhiman"],
	},
	zhengnan: {
		audio: 2,
		trigger: { global: "dieAfter" },
		frequent: true,
		async content(event, trigger, player) {
			await player.draw(3);
			const list = lib.skill.zhengnan.derivation.filter(skill => !player.hasSkill(skill, null, false, false));
			if (list.length > 0) {
				const result =
					list.length > 1
						? await player
								.chooseControl(list)
								.set("prompt", "选择获得一项技能")
								.set("ai", function () {
									const controls = get.event().controls;
									if (controls.includes("oldangxian")) {
										return "oldangxian";
									}
									return controls[0];
								})
								.forResult()
						: { control: list[0] };
				if (result.control) {
					await player.addSkills(result.control);
				}
			}
		},
		ai: { threaten: 2 },
		derivation: ["new_rewusheng", "oldangxian", "rezhiman"],
	},
	wusheng_guansuo: { audio: 1 },
	dangxian_guansuo: { audio: 1 },
	zhiman_guansuo: { audio: 1 },
	xiefang: {
		mod: {
			globalFrom(from, to, distance) {
				return (
					distance -
					game.countPlayer(function (current) {
						return current.hasSex("female");
					})
				);
			},
		},
	},
	qizhi: {
		audio: 2,
		trigger: { player: "useCardToPlayered" },
		filter(event, player) {
			if (!event.targets || !event.isFirstTarget) {
				return false;
			}
			if (_status.currentPhase != player) {
				return false;
			}
			var type = get.type(event.card, "trick");
			if (type != "basic" && type != "trick") {
				return false;
			}
			if (event.noai) {
				return false;
			}
			return game.hasPlayer(function (target) {
				return !event.targets.includes(target) && target.countCards("he") > 0;
			});
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.skill), "弃置一名角色的一张牌，然后其摸一张牌", function (card, player, target) {
					return !_status.event.targets.includes(target) && target.countCards("he") > 0;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					if (target == player) {
						return 2;
					}
					if (get.attitude(player, target) <= 0) {
						return 1;
					}
					return 0.5;
				})
				.set("targets", trigger.targets)
				.forResult();
		},
		async content(event, trigger, player) {
			const target = event.targets[0];
			player.getHistory("custom").push({ [event.name]: true });
			await player.discardPlayerCard(target, true, "he");
			await target.draw();
		},
	},
	jinqu: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		check(event, player) {
			return (
				player.getHistory("custom", function (evt) {
					return evt.qizhi == true;
				}).length >= player.countCards("h")
			);
		},
		prompt(event, player) {
			var num = player.getHistory("custom", function (evt) {
				return evt.qizhi == true;
			}).length;
			return "进趋：是否摸两张牌并将手牌弃置至" + get.cnNumber(num) + "张？";
		},
		async content(event, trigger, player) {
			await player.draw(2);
			const dh =
				player.countCards("h") -
				player.getHistory("custom", function (evt) {
					return evt.qizhi == true;
				}).length;
			if (dh > 0) {
				await player.chooseToDiscard(dh, true, "allowChooseAll");
			}
		},
		ai: { combo: "qizhi" },
	},
	jiaozi: {
		audio: 2,
		trigger: { player: "damageBegin3", source: "damageBegin1" },
		forced: true,
		filter(event, player) {
			return player.isMaxHandcard(true);
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
		ai: { presha: true },
	},
	jiqiao: {
		audio: 2,
		trigger: { player: "phaseUseBegin" },
		direct: true,
		filter(event, player) {
			return player.countCards("he", { type: "equip" }) > 0;
		},
		async content(event, trigger, player) {
			const next = player
				.chooseToDiscard(
					get.prompt2("jiqiao"),
					[1, player.countCards("he", { type: "equip" })],
					"he",
					function (card) {
						return get.type(card) == "equip";
					},
					"allowChooseAll"
				)
				.set("ai", function (card) {
					if (card.name == "bagua") {
						return 10;
					}
					return 7 - get.value(card);
				});
			next.logSkill = "jiqiao";
			const result = await next.forResult();
			if (result.bool) {
				event.cards = get.cards(2 * result.cards.length);
				await player.showCards(event.cards);
			} else {
				event.finish();
				return;
			}
			const gained = [];
			const tothrow = [];
			for (let i = 0; i < event.cards.length; i++) {
				if (get.type(event.cards[i]) != "equip") {
					gained.push(event.cards[i]);
				} else {
					tothrow.push(event.cards[i]);
				}
			}
			await player.gain(gained, "gain2");
			await game.cardsDiscard(tothrow);
		},
		ai: {
			threaten: 1.5,
		},
	},
	linglong: {
		audio: 2,
		trigger: {
			player: ["loseAfter", "disableEquipAfter", "enableEquipAfter"],
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter", "phaseBefore"],
		},
		init(player, skill) {
			player.addExtraEquip(skill, "bagua", true, player => !player.getEquips(2).length && lib.card.bagua);
		},
		onremove(player, skill) {
			delete player.storage[skill];
			player.removeExtraEquip(skill);
		},
		forced: true,
		derivation: "reqicai",
		filter(event, player) {
			if (event.name == "disableEquip" || event.name == "enableEquip") {
				if (!event.slots.includes("equip5")) {
					return false;
				}
			} else if (event.name != "phase" && (event.name != "equip" || event.player != player)) {
				var evt = event.getl(player);
				if (!evt || !evt.es || !evt.es.some(i => get.subtypes(i).includes("equip5"))) {
					return false;
				}
			}
			let skills = player.additionalSkills["linglong"];
			return (skills && skills.length > 0) != player.hasEmptySlot(5);
		},
		direct: true,
		async content(event, trigger, player) {
			player.removeAdditionalSkill("linglong");
			if (player.hasEmptySlot(5)) {
				player.addAdditionalSkill("linglong", ["reqicai"]);
			}
		},
		group: "linglong_bagua",
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha" && player.hasEmptySlot(1)) {
					return num + 1;
				}
			},
			maxHandcard(player, num) {
				if (!player.hasEmptySlot(3) || !player.hasEmptySlot(4)) {
					return;
				}
				return num + 1;
			},
			/*targetInRange(card, player, target, now) {
				if (!player.hasEmptySlot(5)) return;
				var type = get.type(card);
				if (type == "trick" || type == "delay") return true;
			},
			canBeDiscarded(card, source, player) {
				if (!player.hasEmptySlot(5)) return;
				if (get.position(card) == "e" && get.subtypes(card).some(slot => slot == "equip2" || slot == "equip5")) return false;
			},
			cardDiscardable:function (card,player){
				if(player.getEquip(5)) return;
				if(get.position(card)=='e') return false;
			},*/
		},
	},
	linglong_bagua: {
		audio: "linglong",
		audioname2: { re_jsp_huangyueying: "relinglong" },
		inherit: "bagua_skill",
		sourceSkill: "linglong",
		filter(event, player) {
			if (!lib.skill.bagua_skill.filter(event, player)) {
				return false;
			}
			if (!player.hasEmptySlot(2)) {
				return false;
			}
			return true;
		},
		ai: {
			respondShan: true,
			freeShan: true,
			skillTagFilter(player, tag, arg) {
				if (tag !== "respondShan" && tag !== "freeShan") {
					return;
				}
				if (!player.hasEmptySlot(2) || player.hasSkillTag("unequip2")) {
					return false;
				}
				if (!arg || !arg.player) {
					return true;
				}
				if (
					arg.player.hasSkillTag("unequip", false, {
						target: player,
					})
				) {
					return false;
				}
				return true;
			},
			effect: {
				target(card, player, target) {
					if (player == target && get.subtype(card) == "equip2") {
						if (get.equipValue(card) <= 7.5) {
							return 0;
						}
					}
					if (target.getEquip(2)) {
						return;
					}
					return lib.skill.bagua_skill.ai.effect.target.apply(this, arguments);
				},
			},
		},
	},
	zhenwei: {
		audio: 2,
		audioname: ["re_wenpin"],
		trigger: {
			global: "useCardToTarget",
		},
		direct: true,
		filter(event, player) {
			if (player == event.target || player == event.player) {
				return false;
			}
			if (!player.countCards("he")) {
				return false;
			}
			if (event.targets.length > 1) {
				return false;
			}
			if (!event.target) {
				return false;
			}
			if (event.target.hp >= player.hp) {
				return false;
			}

			var card = event.card;
			if (card.name == "sha") {
				return true;
			}
			if (get.color(card) == "black" && get.type(card, "trick") == "trick") {
				return true;
			}
			return false;
		},
		async content(event, trigger, player) {
			let save = false;
			if (get.attitude(player, trigger.target) > 2) {
				if (trigger.card.name == "sha") {
					if (player.countCards("h", "shan") || player.getEquip(2) || trigger.target.hp == 1 || player.hp > trigger.target.hp + 1) {
						if (!trigger.target.countCards("h", "shan") || trigger.target.countCards("h") < player.countCards("h")) {
							save = true;
						}
					}
				} else if (trigger.card.name == "juedou" && trigger.target.hp == 1) {
					save = true;
				} else if (trigger.card.name == "shunshou" && get.attitude(player, trigger.player) < 0 && get.attitude(trigger.player, trigger.target) < 0) {
					save = true;
				}
			}
			const next = player.chooseToDiscard("he", get.prompt(event.name, trigger.target), "弃置一张牌，将" + get.translation(trigger.card) + "转移给自己，或令此牌对其无效");
			next.logSkill = [event.name, trigger.target];
			next.set("ai", function (card) {
				if (_status.event.aisave) {
					return 7 - get.value(card);
				}
				return 0;
			});
			next.set("aisave", save);
			const result = await next.forResult();
			if (result.bool) {
				const result2 = await player
					.chooseControl("转移", "失效", function () {
						var trigger = _status.event.getTrigger();
						var player = _status.event.player;
						if (trigger.card.name == "sha") {
							if (player.countCards("h", "shan")) {
								return "转移";
							}
						} else if (trigger.card.name == "juedou") {
							if (player.countCards("h", "sha")) {
								return "转移";
							}
						}
						return "失效";
					})
					.set("prompt", "将" + get.translation(trigger.card) + "转移给你，或令其失效")
					.forResult();
				if (result2.control == "转移") {
					const drawNext = player.draw();
					trigger.getParent().targets.remove(trigger.target);
					trigger.getParent().triggeredTargets2.remove(trigger.target);
					trigger.getParent().targets.push(player);
					trigger.untrigger();
					trigger.player.line(player);
					await drawNext;
					await game.delayx();
				} else {
					const cards = trigger.cards.filterInD();
					if (cards.length > 0) {
						trigger.player.addSkill("zhenwei2");
						const addNext = trigger.player.addToExpansion(cards, "gain2");
						addNext.gaintag.add("zhenwei2");
						await addNext;
					}
					trigger.targets.length = 0;
					trigger.getParent().triggeredTargets2.length = 0;
				}
			} else {
				event.finish();
				return;
			}
		},
		ai: {
			threaten: 1.1,
		},
	},
	zhenwei2: {
		audio: false,
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		trigger: { global: "phaseEnd" },
		forced: true,
		charlotte: true,
		sourceSkill: "zhenwei",
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		async content(event, trigger, player) {
			const cards = player.getExpansions("zhenwei2");
			if (cards.length) {
				await player.gain(cards, "gain2");
			}
			player.removeSkill("zhenwei2");
		},
	},
	
	
	yawang2: {
		mod: {
			cardEnabled(card, player) {
				if (_status.currentPhase != player) {
					return;
				}
				if (player.countUsed() >= player.storage.yawang) {
					return false;
				}
			},
			cardSavable(card, player) {
				if (_status.currentPhase != player) {
					return;
				}
				if (player.countUsed() >= player.storage.yawang) {
					return false;
				}
			},
		},
	},
	luoyan_tianxiang: {
		inherit: "tianxiang",
		filter(event, player) {
			if (!player.storage.xingwu || !player.storage.xingwu.length) {
				return false;
			}
			if (player.hasSkill("tianxiang")) {
				return false;
			}
			return lib.skill.tianxiang.filter(event, player);
		},
	},
	luoyan_liuli: {
		inherit: "liuli",
		filter(event, player) {
			if (!player.storage.xingwu || !player.storage.xingwu.length) {
				return false;
			}
			if (player.hasSkill("liuli")) {
				return false;
			}
			return lib.skill.liuli.filter(event, player);
		},
	},
	luoyan: {
		locked: true,
		group: ["luoyan_tianxiang", "luoyan_liuli"],
		derivation: ["tianxiang", "liuli"],
		ai: {
			combo: "xingwu",
		},
	},
	xingwu: {
		audio: 2,
		group: ["xingwu_color", "xingwu_color2"],
		subSkill: {
			color: {
				trigger: { player: "phaseZhunbeiBegin" },
				silent: true,
				async content(event, trigger, player) {
					player.storage.xingwu_color = ["black", "red"];
				},
			},
			color2: {
				trigger: { player: "useCard" },
				silent: true,
				filter(event, player) {
					return Array.isArray(player.storage.xingwu_color) && _status.currentPhase == player;
				},
				async content(event, trigger, player) {
					player.storage.xingwu_color.remove(get.color(trigger.card));
				},
			},
		},
		trigger: { player: "phaseDiscardBegin" },
		direct: true,
		filter(event, player) {
			if (!player.storage.xingwu_color) {
				return false;
			}
			var length = player.storage.xingwu_color.length;
			if (length == 0) {
				return false;
			}
			var hs = player.getCards("h");
			if (hs.length == 0) {
				return false;
			}
			if (length == 2) {
				return true;
			}
			var color = player.storage.xingwu_color[0];
			for (var i = 0; i < hs.length; i++) {
				if (get.color(hs[i]) == color) {
					return true;
				}
			}
			return false;
		},
		intro: {
			content: "cards",
		},
		init(player) {
			player.storage.xingwu = [];
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCard(get.prompt("xingwu"), function (card) {
					return _status.event.player.storage.xingwu_color.includes(get.color(card));
				})
				.set("ai", function (card) {
					var player = _status.event.player;
					if (player.storage.xingwu.length == 2) {
						if (
							!game.hasPlayer(function (current) {
								return current != player && current.hasSex("male") && get.damageEffect(current, player, player) > 0 && get.attitude(player, current) < 0;
							})
						) {
							return 0;
						}
					}
					return 7 - get.value(card);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("xingwu");
				if (player.storage.xingwu.length < 2) {
					player.$give(result.cards, player);
				}
				const loseNext = player.lose(result.cards, ui.special);
				player.storage.xingwu = player.storage.xingwu.concat(result.cards);
				player.markSkill("xingwu");
				player.syncStorage("xingwu");
				await loseNext;
			} else {
				event.finish();
				return;
			}
			if (player.storage.xingwu.length == 3) {
				player.$throw(player.storage.xingwu);
				while (player.storage.xingwu.length) {
					player.storage.xingwu.shift().discard();
				}
				player.unmarkSkill("xingwu");
				const result2 = await player
					.chooseTarget(function (card, player, target) {
						return target != player && target.hasSex("male");
					}, "对一名男性角色造成2点伤害并弃置其装备区内的牌")
					.set("ai", function (target) {
						var player = _status.event.player;
						if (get.attitude(player, target) > 0) {
							return -1;
						}
						return get.damageEffect(target, player, player) + target.countCards("e") / 2;
					})
					.forResult();
				if (result2.bool) {
					const target = result2.targets[0];
					const damageNext = target.damage(2);
					event.target = target;
					player.line(target, "green");
					await damageNext;
				} else {
					event.finish();
					return;
				}
			} else {
				event.finish();
				return;
			}
			if (event.target && event.target.isIn()) {
				const es = event.target.getCards("e");
				if (es.length) {
					await event.target.discard(es);
				}
			}
		},
		ai: {
			threaten: 1.5,
		},
	},
	yinbing: {
		trigger: { player: "phaseJieshuBegin" },
		direct: true,
		audio: 2,
		preHidden: true,
		filter(event, player) {
			return player.countCards("he", { type: "basic" }) < player.countCards("he");
		},
		marktext: "兵",
		async content(event, trigger, player) {
			const result = await player
				.chooseCard(
					[1, player.countCards("he") - player.countCards("he", { type: "basic" })],
					"he",
					get.prompt("yinbing"),
					function (card) {
						return get.type(card) != "basic";
					},
					"allowChooseAll"
				)
				.set("ai", function (card) {
					return 6 - get.value(card);
				})
				.setHiddenSkill("yinbing")
				.forResult();
			if (result.bool) {
				player.logSkill("yinbing");
				const addNext = player.addToExpansion(result.cards, player, "give");
				addNext.gaintag.add("yinbing");
				await addNext;
			}
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		ai: {
			effect: {
				target(card, player, target, current) {
					if (card.name == "sha" || card.name == "juedou") {
						if (current < 0) {
							return 1.2;
						}
					}
				},
			},
			threaten(player, target) {
				if (target.getExpansions("yinbing").length) {
					return 2;
				}
				return 1;
			},
			combo: "juedi",
		},
		subSkill: {
			discard: {
				audio: "yinbing",
				trigger: { player: "damageEnd" },
				forced: true,
				filter(event, player) {
					return event.card && player.getExpansions("yinbing").length > 0 && (event.card.name == "sha" || event.card.name == "juedou");
				},
				async content(event, trigger, player) {
					const result = await player.chooseCardButton("移去一张引兵牌", true, player.getExpansions("yinbing")).forResult();
					if (result.bool) {
						await player.loseToDiscardpile(result.links);
					}
				},
			},
		},
		group: "yinbing_discard",
	},
	juedi: {
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return player.getExpansions("yinbing").length > 0;
		},
		forced: true,
		audio: 2,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt2("juedi"), true, function (card, player, target) {
					return player.hp >= target.hp;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					var att = get.attitude(player, target);
					if (att < 2) {
						return att - 10;
					}
					var num = att / 10;
					if (target == player) {
						num += player.maxHp - player.countCards("h") + 0.5;
					} else {
						num += _status.event.n2 * 2;
						if (target.isDamaged()) {
							if (target.hp == 1) {
								num += 3;
							} else if (target.hp == 2) {
								num += 2;
							} else {
								num += 0.5;
							}
						}
					}
					if (target.hasJudge("lebu")) {
						num /= 2;
					}
					return num;
				})
				.set("n2", player.getExpansions("yinbing").length)
				.forResult();
			if (result.bool) {
				player.line(result.targets[0], "green");
				const cards = player.getExpansions("yinbing");
				if (result.targets[0] == player) {
					const loseNext = player.loseToDiscardpile(cards);
					const num = player.maxHp - player.countCards("h");
					await loseNext;
					if (num > 0) {
						await player.draw(num);
					}
				} else {
					const target = result.targets[0];
					await target.recover();
					await player.give(cards, target, "give");
					await target.draw(cards.length);
				}
			}
		},
		ai: {
			combo: "yinbing",
		},
	},
	meibu: {
		audio: 2,
		trigger: { global: "phaseUseBegin" },
		filter(event, player) {
			return event.player != player && get.distance(event.player, player, "attack") > 1;
		},
		logTarget: "player",
		check(event, player) {
			if (get.attitude(player, event.player) >= 0) {
				return false;
			}
			var e2 = player.getEquip(2);
			if (e2) {
				if (e2.name == "tengjia" || e2.name == "rewrite_tengjia") {
					return true;
				}
				if (e2.name == "bagua" || e2.name == "rewrite_bagua") {
					return true;
				}
			}
			return player.countCards("h", "shan") > 0;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			target.addTempSkill("meibu_viewas");
			target.addTempSkill("meibu_range");
			target.storage.meibu = player;
			target.markSkillCharacter("meibu", player, "魅步", `锦囊牌均视为杀且${get.translation(player)}视为在攻击范围内`);
		},
		ai: {
			expose: 0.2,
		},
		subSkill: {
			range: {
				mod: {
					targetInRange(card, player, target) {
						if (card.name == "sha" && target == player.storage.meibu) {
							return true;
						}
					},
				},
				onremove(player) {
					game.broadcast(function (player) {
						if (player.marks.meibu) {
							player.marks.meibu.delete();
							delete player.marks.meibu;
						}
					}, player);
					if (player.marks.meibu) {
						player.marks.meibu.delete();
						delete player.marks.meibu;
						game.addVideo("unmark", player, "meibu");
					}
				},
				trigger: { player: "useCard" },
				forced: true,
				popup: false,
				filter(event, player) {
					return event.skill == "meibu_viewas";
				},
				async content(event, trigger, player) {
					player.removeSkill("meibu_viewas");
					game.broadcastAll(player => {
						if (player.marks.meibu && player.marks.meibu.info) {
							player.marks.meibu.info.content = player.marks.meibu.info.content.slice(8);
						}
					}, player);
				},
			},
			viewas: {
				mod: {
					cardEnabled(card, player) {
						if (card.name != "sha" && get.type(card, "trick") == "trick") {
							return false;
						}
					},
					cardUsable(card, player) {
						if (card.name != "sha" && get.type(card, "trick") == "trick") {
							return false;
						}
					},
					cardRespondable(card, player) {
						if (card.name != "sha" && get.type(card, "trick") == "trick") {
							return false;
						}
					},
					cardSavable(card, player) {
						if (card.name != "sha" && get.type(card, "trick") == "trick") {
							return false;
						}
					},
				},
				enable: ["chooseToUse", "chooseToRespond"],
				filterCard(card) {
					return get.type(card, "trick") == "trick";
				},
				viewAs: { name: "sha" },
				check() {
					return 1;
				},
				ai: {
					effect: {
						target(card, player, target, current) {
							if (get.tag(card, "respondSha") && current < 0) {
								return 0.8;
							}
						},
					},
					respondSha: true,
					order: 4,
					useful: -1,
					value: -1,
				},
			},
		},
	},
	mumu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterCard(card, player, target) {
			return card.name == "sha" || (get.type(card, "trick") == "trick" && get.color(card) == "black");
		},
		check(card) {
			return 7 - get.value(card);
		},
		filterTarget(card, player, target) {
			if (target == player) {
				return false;
			}
			return target.getEquips(1).length > 0 || target.getEquips(2).length > 0;
		},
		async content(event, trigger, player) {
			const { target } = event;
			const e1 = target.getEquips(1);
			const e2 = target.getEquips(2);
			event.e1 = e1;
			event.e2 = e2;
			let result;
			if (e1.length && e2.length) {
				result = await player
					.chooseControl("武器牌", "防具牌")
					.set("ai", function () {
						if (_status.event.player.getEquip(2)) {
							return "武器牌";
						}
						return "防具牌";
					})
					.forResult();
			} else if (e1.length) {
				event.choice = "武器牌";
			} else {
				event.choice = "防具牌";
			}
			const choice = event.choice || result.control;
			if (choice == "武器牌") {
				if (event.e1) {
					await target.discard(event.e1);
				}
				await player.draw();
			} else {
				if (event.e2) {
					const equipNext = player.equip(event.e2);
					target.$give(event.e2, player);
					await equipNext;
				}
			}
		},
		ai: {
			order: 8,
			result: {
				target(player, target) {
					if (target.getEquip(2) && !player.getEquip(2)) {
						return -2;
					}
					return -1;
				},
			},
		},
	},
	fentian: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		direct: true,
		filter(event, player) {
			if (player.countCards("h") >= player.hp) {
				return false;
			}
			return game.hasPlayer(function (current) {
				return player != current && player.inRange(current) && current.countCards("he");
			});
		},
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget("焚天：选择一名攻击范围内的角色，将其一张牌置于你的武将牌上", true, function (card, player, target) {
					return player != target && player.inRange(target) && target.countCards("he") > 0;
				})
				.set("ai", function (target) {
					return -get.attitude(_status.event.player, target);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("fentian", result.targets);
				event.target = result.targets[0];
				const result2 = await player.choosePlayerCard(result.targets[0], "he", true).forResult();
				if (result2.bool) {
					const addNext = player.addToExpansion(result2.links, event.target, "give");
					addNext.gaintag.add("fentian");
					await addNext;
				}
			} else {
				event.finish();
				return;
			}
		},
		mod: {
			attackRange(from, distance) {
				return distance + from.getExpansions("fentian").length;
			},
		},
	},
	zhiri: {
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		juexingji: true,
		audio: 2,
		skillAnimation: true,
		animationColor: "fire",
		derivation: "xintan",
		filter(event, player) {
			return player.getExpansions("fentian").length >= 3;
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			player.loseMaxHp();
			player.storage.zhiri = true;
			player.addSkills("xintan");
		},
		ai: {
			combo: "fentian",
		},
	},
	xintan: {
		enable: "phaseUse",
		usable: 1,
		audio: 2,
		filter(event, player) {
			return player.getExpansions("fentian").length >= 2;
		},
		filterTarget: true,
		prompt: "移去两张“焚”并令一名角色失去1点体力",
		async content(event, trigger, player) {
			const { target } = event;
			const result = await player.chooseCardButton(2, "移去两张“焚”并令" + get.translation(target) + "失去1点体力", player.getExpansions("fentian"), true).forResult();
			if (result.bool) {
				await player.loseToDiscardpile(result.links);
				await target.loseHp();
			}
		},
		ai: {
			order: 8,
			result: { target: -1 },
			combo: "fentian",
		},
	},
	danji: {
		audio: 2,
		skillAnimation: true,
		animationColor: "water",
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		juexingji: true,
		derivation: ["mashu", "nuzhan"],
		filter(event, player) {
			var zhu = get.zhu(player);
			if (zhu && zhu.isZhu) {
				var name = zhu.name;
				while (name.indexOf("_") != -1) {
					name = name.slice(name.indexOf("_") + 1);
				}
				if (name.indexOf("liubei") == 0) {
					return false;
				}
			}
			return !player.storage.danji && player.countCards("h") > player.hp;
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			player.loseMaxHp();
			player.addSkills(["mashu", "nuzhan"]);
		},
		ai: {
			maixie: true,
			skillTagFilter: (player, tag, arg) => {
				if (tag === "maixie") {
					if (player.hp < 2 || player.storage.danji || player.hasSkill("nuzhan") || player.countCards("h") !== player.hp) {
						return false;
					}
					let zhu = get.zhu(player);
					if (zhu && zhu.isZhu) {
						let name = zhu.name;
						while (name.indexOf("_") !== -1) {
							name = name.slice(name.indexOf("_") + 1);
						}
						if (name.indexOf("liubei") == 0) {
							return false;
						}
					}
					return true;
				}
			},
			effect: {
				target: (card, player, target) => {
					let hs = target.countCards("h");
					if (target.hp < 3 || target.storage.danji || target.hasSkill("nuzhan") || hs > target.hp + 1) {
						return;
					}
					let zhu = get.zhu(target);
					if (zhu && zhu.isZhu) {
						let name = zhu.name;
						while (name.indexOf("_") !== -1) {
							name = name.slice(name.indexOf("_") + 1);
						}
						if (name.indexOf("liubei") == 0) {
							return;
						}
					}
					if (get.tag(card, "draw")) {
						return 1.6;
					}
					if (get.tag(card, "lose") || get.tag(card, "discard")) {
						return [1, -0.8];
					}
					if (hs === target.hp && get.tag(card, "damage")) {
						return [1, target.hp / 3];
					}
					if (hs > target.hp && target.hp > 3 && (card.name === "shan" || card.name === "wuxie")) {
						return "zeroplayertarget";
					}
				},
			},
			combo: "new_rewusheng",
		},
	},
	nuzhan: {
		popup: false,
		silent: true,
		firstDo: true,
		trigger: { player: "useCard1" },
		filter(event, player) {
			return event.card && event.card.name == "sha" && event.addCount !== false && event.cards && event.cards.length == 1 && get.type(event.cards[0], "trick") == "trick";
		},
		forced: true,
		async content(event, trigger, player) {
			trigger.addCount = false;
			if (player.stat[player.stat.length - 1].card.sha > 0) {
				player.stat[player.stat.length - 1].card.sha--;
			}
		},
		ai: {
			combo: "wusheng",
		},
		group: "nuzhan2",
	},
	nuzhan2: {
		audio: "nuzhan",
		trigger: { player: "useCard1" },
		forced: true,
		popup: false,
		silent: true,
		firstDo: true,
		sourceSkill: "nuzhan",
		filter(event, player) {
			return event.card && event.card.name == "sha" && event.cards && event.cards.length == 1 && get.type(event.cards[0]) == "equip";
		},
		async content(event, trigger, player) {
			trigger.baseDamage++;
		},
	},
	
	
	xisheng: {
		enable: "chooseToUse",
		usable: 1,
		viewAs: { name: "tao" },
		viewAsFilter(player) {
			return player != _status.currentPhase && player.countCards("hes") > 1;
		},
		selectCard: 2,
		filterCard: true,
		position: "hes",
	},
	shulv: {
		inherit: "zhiheng",
		prompt: "弃置一张牌并摸一张牌",
		selectCard: 1,
		filter(event, player) {
			return player.countCards("hs") > player.hp;
		},
	},
	xiandeng: {
		mod: {
			cardUsable(card, player, num) {
				if (card.name == "sha") {
					return num + 1;
				}
			},
			targetInRange(card, player) {
				if (card.name == "sha" && player.countUsed("sha", true) == 0) {
					return true;
				}
			},
		},
	},
	qingyi: {
		audio: 2,
		trigger: { player: "phaseJudgeBefore" },
		direct: true,
		async content(event, trigger, player) {
			const check = player.countCards("h") > 2;
			const result = await player
				.chooseTarget(get.prompt("qingyi"), "跳过判定阶段和摸牌阶段，视为对一名其他角色使用一张【杀】", function (card, player, target) {
					if (player == target) {
						return false;
					}
					return player.canUse({ name: "sha" }, target, false);
				})
				.set("check", check)
				.set("ai", function (target) {
					if (!_status.event.check) {
						return 0;
					}
					return get.effect(target, { name: "sha" }, _status.event.player);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("qingyi", result.targets);
				const next = player.useCard({ name: "sha", isCard: true }, result.targets[0], false);
				trigger.cancel();
				player.skip("phaseDraw");
				await next;
			}
		},
	},
	qingyi1: {
		audio: true,
		trigger: { player: "phaseZhunbeiBegin" },
		direct: true,
		sourceSkill: "qingyi",
		async content(event, trigger, player) {
			player.addSkill("qingyi3");
			const check = player.countCards("h") > 2;
			const next = player.chooseTarget(get.prompt2("qingyi"), function (card, player, target) {
				if (player == target) {
					return false;
				}
				return player.canUse({ name: "sha" }, target);
			});
			next.ai = function (target) {
				if (!check) {
					return 0;
				}
				return get.effect(target, { name: "sha" }, _status.event.player);
			};
			const result = await next.forResult();
			if (result.bool) {
				player.logSkill("qingyi1", result.targets);
				const next2 = player.useCard({ name: "sha", isCard: true }, result.targets[0], false);
				player.skip("phaseJudge");
				player.skip("phaseDraw");
				player.removeSkill("qingyi3");
				await next2;
			} else {
				player.removeSkill("qingyi3");
			}
		},
	},
	qingyi2: {
		audio: true,
		trigger: { player: "phaseUseBefore" },
		direct: true,
		sourceSkill: "qingyi",
		filter(event, player) {
			return player.countCards("he", { type: "equip" }) > 0;
		},
		async content(event, trigger, player) {
			player.addSkill("qingyi3");
			const check = player.countCards("h") <= player.hp;
			const result = await player
				.chooseCardTarget({
					prompt: get.prompt2("qingyi"),
					filterCard(card, player) {
						return get.type(card) == "equip" && lib.filter.cardDiscardable(card, player);
					},
					position: "he",
					filterTarget(card, player, target) {
						if (player == target) {
							return false;
						}
						return player.canUse({ name: "sha" }, target);
					},
					ai1(card) {
						if (!_status.event.check) {
							return 0;
						}
						return 6 - get.value(card);
					},
					ai2(target) {
						if (!_status.event.check) {
							return 0;
						}
						return get.effect(target, { name: "sha" }, _status.event.player);
					},
					check: check,
				})
				.forResult();
			if (result.bool) {
				player.logSkill("qingyi2", result.targets);
				const next1 = player.discard(result.cards[0]);
				const next2 = player.useCard({ name: "sha", isCard: true }, result.targets[0]);
				trigger.cancel();
				player.removeSkill("qingyi3");
				await next1;
				await next2;
			} else {
				player.removeSkill("qingyi3");
			}
		},
	},
	qingyi3: {
		mod: {
			targetInRange(card, player, target, now) {
				return true;
			},
		},
	},
	
	
	chenqing: {
		audio: 2,
		trigger: { global: "dying" },
		filter(event, player) {
			return event.player.hp <= 0 && game.hasPlayer(current => current != player && current != event.player);
		},
		round: 1,
		async cost(event, trigger, player) {
			const { player: target } = trigger;
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), (card, player, target) => {
					return target != player && target != get.event().targetx;
				})
				.set("ai", target => {
					const { player, targetx } = get.event();
					if (get.attitude(player, targetx) > 0) {
						const att1 = get.attitude(target, player);
						const att2 = get.attitude(target, targetx);
						const att3 = get.attitude(player, target);
						if (att3 < 0) {
							return 0;
						}
						return att1 / 2 + att2 + att3;
					}
					return 0;
				})
				.set("targetx", target)
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			await target.draw(4);
			if (!target.countCards("he", card => lib.filter.cardDiscardable(card, target, "chenqing"))) {
				return;
			}
			const { player: tosave } = trigger;
			const att = get.attitude(target, tosave);
			const hastao = target.countCards("hs", card => target.canSaveCard(card, tosave)) >= 1 - tosave.hp;
			const result = await target
				.chooseToDiscard(4, true, "he")
				.set("ai", card => {
					const { hastao, att } = get.event();
					if (!hastao && att > 0) {
						const suit = get.suit(card);
						for (let i = 0; i < ui.selected.cards.length; i++) {
							if (get.suit(ui.selected.cards[i]) == suit) {
								return -4 - get.value(card);
							}
						}
					}
					if (att < 0 && ui.selected.cards.length == 3) {
						const suit = get.suit(card);
						for (let i = 0; i < ui.selected.cards.length; i++) {
							if (get.suit(ui.selected.cards[i]) == suit) {
								return -get.value(card);
							}
						}
						return -10 - get.value(card);
					}
					return -get.value(card);
				})
				.set("hastao", hastao)
				.set("att", att)
				.forResult();
			if (result?.cards?.length === 4) {
				const suits = result.cards.map(card => get.suit(card)).toUniqued();
				const tao = get.autoViewAs({ name: "tao", isCard: true });
				if (suits.length == 4 && lib.filter.cardSavable(tao, target, tosave)) {
					await target.useCard(tao, tosave);
				}
			}
		},
		ai: {
			expose: 0.2,
			threaten: 1.5,
		},
	},
	mozhi: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		filter(event, player) {
			return player.getHistory("useCard", evt => evt.isPhaseUsing() && ["basic", "trick"].includes(get.type(evt.card))).length > 0 && player.countCards("hs") > 0;
		},
		direct: true,
		async content(event, trigger, player) {
			let count = 2;
			let history = player.getHistory("useCard", evt => evt.isPhaseUsing() && ["basic", "trick"].includes(get.type(evt.card)));
			while (count-- && history.length && player.countCards("hs")) {
				let card = history.shift().card;
				card = { name: card.name, nature: card.nature };
				if (player.hasUseTarget(card, true, true)) {
					const name = `${event.name}_backup`;
					game.broadcastAll(
						(name, card) => {
							lib.skill[name].viewAs = card;
						},
						name,
						card
					);
					const next = player.chooseToUse();
					next.logSkill = event.name;
					next.set("openskilldialog", `默识：将一张手牌当${get.translation(card)}使用`);
					next.set("norestore", true);
					next.set("_backupevent", name);
					next.set("custom", {
						add: {},
						replace: { window() {} },
					});
					next.backup(name);
					const result = await next.forResult();
					if (!result?.bool) {
						break;
					}
				} else {
					break;
				}
			}
		},
		subSkill: {
			backup: {
				filterCard(card) {
					return get.itemtype(card) == "card";
				},
				selectCard: 1,
				position: "hs",
				popname: true,
				log: false,
			},
		},
	},
	
	ranshang2: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		forced: true,
		sourceSkill: "ranshang",
		filter(event, player) {
			return player.countMark("ranshang") > 0;
		},
		async content(event, trigger, player) {
			player.loseHp(player.countMark("ranshang"));
			if (player.countMark("ranshang") > 2) {
				player.loseMaxHp(2);
				player.draw(2);
			}
		},
	},
	
	hanyong3: {
		audio: false,
		trigger: { source: "damageBegin1" },
		forced: true,
		onremove: true,
		sourceSkill: "hanyong",
		filter(event, player) {
			return event.card == player.storage.hanyong3;
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
	},
	yishe: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		filter(event, player) {
			return !player.getExpansions("yishe").length;
		},
		intro: {
			content: "expansion",
			markcount: "expansion",
		},
		async content(event, trigger, player) {
			await player.draw(2);
			const cards = player.getCards("he");
			let result;
			if (!cards.length) {
				event.finish();
				return;
			} else if (cards.length <= 2) {
				event._result = { bool: true, cards: cards };
				result = event._result;
			} else {
				result = await player.chooseCard(2, "he", true, "选择两张牌作为“米”").forResult();
			}
			if (result.bool) {
				const next = player.addToExpansion(result.cards, player, "give");
				next.gaintag.add("yishe");
				await next;
			}
		},
		group: "yishe_recover",
		ai: { combo: "bushi" },
		subSkill: {
			recover: {
				audio: "yishe",
				trigger: {
					player: ["loseAfter"],
					global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				filter(event, player) {
					if (player.isHealthy()) {
						return false;
					}
					var evt = event.getl(player);
					if (!evt || !evt.xs || !evt.xs.length || player.getExpansions("yishe").length > 0) {
						return false;
					}
					if (event.name == "lose") {
						for (var i in event.gaintag_map) {
							if (event.gaintag_map[i].includes("yishe")) {
								return true;
							}
						}
						return false;
					}
					return player.hasHistory("lose", function (evt) {
						if (event != evt.getParent()) {
							return false;
						}
						for (var i in evt.gaintag_map) {
							if (evt.gaintag_map[i].includes("yishe")) {
								return true;
							}
						}
						return false;
					});
				},
				forced: true,
				async content(event, trigger, player) {
					await player.recover();
				},
			},
		},
	},
	bushi: {
		audio: 2,
		trigger: { player: "damageEnd", source: "damageEnd" },
		getIndex: event => event.num,
		filter(event, player) {
			if (event._notrigger.includes(event.player)) {
				return false;
			}
			return event.player.isIn() && player.countExpansions("yishe") && event.num > 0;
		},
		async cost(event, trigger, player) {
			const result = await trigger.player.chooseCardButton("选择获得一张“米”", player.getExpansions("yishe")).forResult();
			event.result = {
				bool: result.bool,
				cost_data: result.links,
			};
		},
		async content(event, trigger, player) {
			const { player: target } = trigger;
			player.line(target);
			await target.gain(event.cost_data, "give", player, "bySelf");
		},
		ai: { combo: "yishe" },
	},
	midao: {
		audio: 2,
		trigger: { global: "judge" },
		direct: true,
		filter(event, player) {
			return player.getExpansions("yishe").length && event.player.isIn();
		},
		async content(event, trigger, player) {
			const list = player.getExpansions("yishe");
			const result = await player
				.chooseButton([get.translation(trigger.player) + "的" + (trigger.judgestr || "") + "判定为" + get.translation(trigger.player.judging[0]) + "，" + get.prompt("midao"), list, "hidden"], function (button) {
					var card = button.link;
					var trigger = _status.event.getTrigger();
					var player = _status.event.player;
					var judging = _status.event.judging;
					var result = trigger.judge(card) - trigger.judge(judging);
					var attitude = get.attitude(player, trigger.player);
					return result * attitude;
				})
				.set("judging", trigger.player.judging[0])
				.set("filterButton", function (button) {
					var player = _status.event.player;
					var card = button.link;
					var mod2 = game.checkMod(card, player, "unchanged", "cardEnabled2", player);
					if (mod2 != "unchanged") {
						return mod2;
					}
					var mod = game.checkMod(card, player, "unchanged", "cardRespondable", player);
					if (mod != "unchanged") {
						return mod;
					}
					return true;
				})
				.forResult();
			if (result.bool) {
				event.forceDie = true;
				const respondNext = player.respond(result.links, "midao", "highlight", "noOrdering");
				result.cards = result.links;
				const card = result.cards[0];
				event.card = card;
				await respondNext;
				if (trigger.player.judging[0].clone) {
					trigger.player.judging[0].clone.classList.remove("thrownhighlight");
					game.broadcast(function (card) {
						if (card.clone) {
							card.clone.classList.remove("thrownhighlight");
						}
					}, trigger.player.judging[0]);
					game.addVideo("deletenode", player, get.cardsInfo([trigger.player.judging[0].clone]));
				}
				game.cardsDiscard(trigger.player.judging[0]);
				trigger.player.judging[0] = result.cards[0];
				trigger.orderingCards.addArray(result.cards);
				game.log(trigger.player, "的判定牌改为", card);
				await game.delay(2);
			} else {
				event.finish();
			}
		},
		ai: {
			combo: "yishe",
			rejudge: true,
			tag: {
				rejudge: 0.6,
			},
		},
	},
	fengpo: {
		audio: 2,
		trigger: {
			player: "useCardToPlayered",
		},
		filter(event, player) {
			if (event.targets.length != 1 || !["sha", "juedou"].includes(event.card.name)) {
				return false;
			}
			var evtx = event.getParent();
			return !player.hasHistory(
				"useCard",
				function (evt) {
					return evt != evtx && evt.card.name == event.card.name;
				},
				evtx
			);
		},
		async cost(event, trigger, player) {
			const str1 = get.translation(trigger.card),
				str2 = get.translation(trigger.target);
			const result = await player
				.chooseControl("摸X加1伤", "摸1加X伤", "cancel2")
				.set("prompt", get.prompt(event.skill, trigger.target))
				.set("prompt2", "你可以选择一项：1.摸X张牌，令" + str1 + "的伤害+1；2.摸一张牌，令" + str1 + "的伤害+X（X为" + str2 + "的♦牌的数量）。")
				.forResult();
			if (result.control != "cancel2") {
				event.result = {
					bool: true,
					cost_data: result.index,
				};
			}
		},
		logTarget: "target",
		async content(event, trigger, player) {
			const {
				cost_data: index,
				targets: [target],
			} = event;
			const nd = target.countCards("he", { suit: "diamond" });
			let draw = 1,
				damage = 1;
			if (index == 0) {
				draw = nd;
			} else {
				damage = nd;
			}
			await player.draw(draw);
			const evt = trigger.getParent();
			if (typeof evt.baseDamage != "number") {
				evt.baseDamage = 1;
			}
			evt.baseDamage += damage;
		},
	},
	fengpo2: {
		trigger: { source: "damageBegin1" },
		sourceSkill: "fengpo",
		filter(event) {
			return event.card && (event.card.name == "sha" || event.card.name == "juedou") && event.notLink();
		},
		forced: true,
		audio: false,
		async content(event, trigger, player) {
			if (typeof player.storage.fengpo === "number") {
				trigger.num += player.storage.fengpo;
			}
		},
	},
	fengpo3: { charlotte: true },
	//士燮
	biluan: {
		audio: 2,
		trigger: { player: "phaseDrawBegin1" },
		check(event, player) {
			if (player.countCards("h") > player.hp) {
				return true;
			}
			if (player.hasJudge("lebu")) {
				return true;
			}
			var ng = [];
			var players = game.filterPlayer();
			for (var i = 0; i < players.length; i++) {
				if (players[i].group != "unknown") {
					ng.add(players[i].group);
				}
			}
			ng = ng.length;
			if (ng < 2) {
				return false;
			}
			var nai = 0;
			for (var i = 0; i < players.length; i++) {
				if (players[i] != player) {
					var dist = get.distance(players[i], player, "attack");
					if (dist <= 1 && dist + ng > 1) {
						nai++;
					}
				}
			}
			return nai >= 2;
		},
		filter(event, player) {
			return (
				!event.numFixed &&
				game.hasPlayer(function (current) {
					return current != player && get.distance(current, player) <= 1;
				})
			);
		},
		async content(event, trigger, player) {
			if (!player.hasSkill("rebiluan2")) {
				player.addSkill("rebiluan2");
			}
			const ng = [];
			const players = game.filterPlayer();
			for (const current of players) {
				if (current.group !== "unknown") {
					ng.add(current.group);
				}
			}
			player.$damagepop(ng.length, "unknownx");
			player.storage.rebiluan2 += ng.length;
			player.markSkill("rebiluan2");
			game.addVideo("storage", player, ["biluan", player.storage.rebiluan2]);
			trigger.changeToZero();
		},
	},
	lixia: {
		audio: 2,
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player.isIn() && event.player != player && !event.player.inRange(player);
		},
		forced: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(
					function (card, player, target) {
						return target == player || target == _status.event.source;
					},
					true,
					"礼下：选择一个目标摸一张牌"
				)
				.set("ai", function (target) {
					if (get.attitude(player, trigger.player) > 2) {
						return 114514 - target.countCards();
					}
					return player == target ? 1 : 0;
				})
				.set("source", trigger.player)
				.forResult();
			const drawNext = result.targets.length ? result.targets[0].draw() : null;
			if (result.targets.length) {
				player.line(result.targets[0], "green");
			}
			if (!player.hasSkill("rebiluan2")) {
				player.addSkill("rebiluan2");
			}
			player.storage.rebiluan2--;
			player.markSkill("rebiluan2");
			game.addVideo("storage", player, ["biluan", player.storage.rebiluan2]);
			if (drawNext) {
				await drawNext;
			}
		},
		ai: {
			combo: "biluan",
			halfneg: true,
		},
	},
	olbiluan: {
		audio: "biluan",
		trigger: { player: "phaseJieshuBegin" },
		checkx(player) {
			var ng = Math.min(4, game.countPlayer());
			var nai = 0;
			for (var i = 0; i < game.players.length; i++) {
				if (game.players[i] != player) {
					var dist = get.distance(game.players[i], player, "attack");
					if (dist <= 1 && dist + ng > 1) {
						nai++;
					}
				}
			}
			return nai >= 2;
		},
		filter(event, player) {
			return (
				player.countCards("he") &&
				game.hasPlayer(function (current) {
					return current != player && get.distance(current, player) <= 1;
				})
			);
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseToDiscard("he", get.prompt2("olbiluan"))
				.set("logSkill", "olbiluan")
				.set("ai", function (card) {
					if (_status.event.check) {
						return 6 - get.value(card);
					}
					return 0;
				})
				.set("check", lib.skill.olbiluan.checkx(player))
				.forResult();
			if (result.bool) {
				player.addSkill("rebiluan2");
				const num = game.countGroup();
				player.$damagepop(num, "unknownx");
				player.storage.rebiluan2 += num;
				player.markSkill("rebiluan2");
				game.addVideo("storage", player, ["rebiluan2", player.storage.rebiluan2]);
			}
		},
	},
	ollixia: {
		audio: "lixia",
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player.isIn() && event.player != player && !event.player.inRange(player);
		},
		forced: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(
					function (card, player, target) {
						return target == player || target == _status.event.source;
					},
					true,
					"礼下：请选择一个目标令其摸牌并减少你与其他角色的距离"
				)
				.set("ai", function (target) {
					return player == target ? 1 : 0;
				})
				.set("source", trigger.player)
				.forResult();
			const drawNext = result.targets.length ? result.targets[0].draw(result.targets[0] == player ? 1 : 2) : null;
			if (result.targets.length) {
				player.line(result.targets[0], "green");
			}
			if (!player.hasSkill("rebiluan2")) {
				player.addSkill("rebiluan2");
			}
			player.storage.rebiluan2--;
			player.markSkill("rebiluan2");
			game.addVideo("storage", player, ["rebiluan2", player.storage.rebiluan]);
			if (drawNext) {
				await drawNext;
			}
		},
		ai: {
			combo: "rebiluan",
			halfneg: true,
		},
	},
	rebiluan2: {
		mark: true,
		charlotte: true,
		intro: {
			content(storage) {
				if (storage > 0) {
					return "其他角色计算与你的距离时+" + storage;
				} else if (storage < 0) {
					return "其他角色计算与你的距离时" + storage;
				} else {
					return "无距离变化";
				}
			},
		},
		init(player) {
			if (typeof player.storage.rebiluan2 != "number") {
				player.storage.rebiluan2 = 0;
			}
		},
		mod: {
			globalTo(from, to, distance) {
				if (typeof to.storage.rebiluan2 == "number") {
					return distance + to.storage.rebiluan2;
				}
			},
		},
	},
	rebiluan: {
		audio: "biluan",
		trigger: { player: "phaseJieshuBegin" },
		checkx(player) {
			var ng = Math.min(4, game.countPlayer());
			var nai = 0;
			for (var i = 0; i < game.players.length; i++) {
				if (game.players[i] != player) {
					var dist = get.distance(game.players[i], player, "attack");
					if (dist <= 1 && dist + ng > 1) {
						nai++;
					}
				}
			}
			return nai >= 2;
		},
		filter(event, player) {
			return (
				player.countCards("he") &&
				game.hasPlayer(function (current) {
					return current != player && get.distance(current, player) <= 1;
				})
			);
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseToDiscard("he", get.prompt2("rebiluan"))
				.set("logSkill", "rebiluan")
				.set("check", lib.skill.rebiluan.checkx(player))
				.set("ai", function (card) {
					if (_status.event.check) {
						return 6 - get.value(card);
					}
					return 0;
				})
				.forResult();
			if (result.bool) {
				player.addSkill("rebiluan2");
				const ng = Math.min(4, game.countPlayer());
				player.$damagepop(ng, "unknownx");
				player.storage.rebiluan2 += ng;
				player.markSkill("rebiluan2");
				game.addVideo("storage", player, ["rebiluan2", player.storage.rebiluan2]);
			}
		},
	},
	relixia: {
		audio: "lixia",
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player.isIn() && event.player != player && !player.inRangeOf(event.player);
		},
		forced: true,
		async content(event, trigger, player) {
			let result;
			if (trigger.player.isDead()) {
				event._result = { bool: true, links: [0] };
				result = event._result;
			} else {
				const list = ["令自己摸一张牌", "令XXX摸两张牌", "令XXX回复1点体力"];
				const card = get.translation(trigger.player);
				result = await player
					.chooseButton(
						[
							"【礼下】：请选择一至两项",
							[
								list.map((item, index) => {
									return [index, item.replace(/XXX/g, card)];
								}),
								"textbutton",
							],
						],
						true,
						[1, 2]
					)
					.set("dialog", event.videoId)
					.set("filterButton", function (button) {
						if (button.link == 2) {
							return _status.event.bool1;
						}
						return true;
					})
					.set("bool1", trigger.player.isDamaged())
					.set("ai", function (button) {
						var player = _status.event.player;
						var event = _status.event.getTrigger();
						if (button.link && get.attitude(player, event.player) <= 0) {
							return 0;
						}
						return button.link * Math.random();
					})
					.forResult();
			}
			const nexts = [];
			const map = [
				function (trigger, player, event) {
					nexts.push(player.draw());
				},
				function (trigger, player, event) {
					if (!result.links.includes(2)) {
						player.line(trigger.player);
					}
					nexts.push(trigger.player.draw(2));
				},
				function (trigger, player, event) {
					player.line(trigger.player);
					nexts.push(trigger.player.recover());
				},
			];
			result.links.sort();
			for (let i = 0; i < result.links.length; i++) {
				game.log(player, "选择了", "#g【礼下】", "的", "#y选项" + get.cnNumber(result.links[i] + 1, true));
				map[result.links[i]](trigger, player, event);
			}
			player.addSkill("rebiluan2");
			player.storage.rebiluan2 -= result.links.length;
			player.markSkill("rebiluan2");
			game.addVideo("storage", player, ["rebiluan2", player.storage.rebiluan2]);
			for (const next of nexts) {
				await next;
			}
		},
		ai: {
			combo: "olbiluan",
			halfneg: true,
		},
	},
	guiming: {
		audio: 2,
		zhuSkill: true,
		locked: true,
		ai: { combo: "recanshi" },
	},
	canshi: {
		audio: 2,
		trigger: { player: "phaseDrawBegin1" },
		check(event, player) {
			var num = game.countPlayer(function (current) {
				if (player.hasZhuSkill("guiming") && current.group == "wu") {
					return true;
				}
				return current.isDamaged();
			});
			return num > 3;
		},
		prompt(event, player) {
			var num = game.countPlayer(function (current) {
				if (player.hasZhuSkill("guiming") && current.group == "wu" && current != player) {
					return true;
				}
				return current.isDamaged();
			});
			return "残蚀：是否改为摸" + get.cnNumber(num) + "张牌？";
		},
		filter(event, player) {
			return !event.numFixed;
		},
		async content(event, trigger, player) {
			trigger.changeToZero();
			const num = game.countPlayer(current => {
				if (player.hasZhuSkill("guiming") && current.group === "wu" && current !== player) {
					return true;
				}
				return current.isDamaged();
			});
			if (num > 0) {
				player.draw(num);
			}
			player.addTempSkill("canshi_effect");
		},
		subSkill: {
			effect: {
				audio: "canshi",
				mod: {
					aiOrder(player, card, num) {
						if (!["basic", "trick"].includes(get.type2(card))) {
							return;
						}
						if (!player.needsToDiscard()) {
							return 0.1;
						}
					},
				},
				trigger: { player: "useCard" },
				forced: true,
				filter(event, player) {
					if (player.countCards("he") == 0) {
						return false;
					}
					let type = get.type(event.card, "trick");
					return type == "basic" || type == "trick";
				},
				autodelay: true,
				async content(event, trigger, player) {
					await player
						.chooseToDiscard(true, "he", card => {
							const { player, usefulCards } = get.event();
							if (usefulCards.includes(card)) {
								return 0.1;
							}
							return 20 - get.value(card);
						})
						.set(
							"usefulCards",
							player.getDiscardableCards(player, "h", card => player.getUseValue(card))
						);
				},
			},
		},
	},

	chouhai: {
		audio: 2,
		trigger: { player: "damageBegin3" },
		forced: true,
		check() {
			return false;
		},
		filter(event, player) {
			return player.countCards("h") == 0;
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
		ai: {
			neg: true,
			effect: {
				target(card, player, target, current) {
					if (get.tag(card, "damage") && target.countCards("h") == 0) {
						return [1, -2];
					}
				},
			},
		},
	},
	recanshi: {
		audio: "canshi",
		trigger: { player: "phaseDrawBegin2" },
		check(event, player) {
			if (
				player.skipList.includes("phaseUse") ||
				!player.countCards("h", function (card) {
					return get.type(card, "trick") == "trick" && player.hasUseTarget(card);
				})
			) {
				return true;
			}
			let num = game.countPlayer(current => {
				if (player.hasZhuSkill("guiming") && current.group == "wu") {
					return true;
				}
				return current.isDamaged();
			});
			return num > 1;
		},
		prompt(event, player) {
			let num = game.countPlayer(current => {
				if (player.hasZhuSkill("guiming") && current.group == "wu" && current != player) {
					return true;
				}
				return current.isDamaged();
			});
			return "残蚀：是否多摸" + get.cnNumber(num) + "张牌？";
		},
		filter(event, player) {
			return (
				!event.numFixed &&
				game.hasPlayer(current => {
					if (player.hasZhuSkill("guiming") && current.group == "wu" && current != player) {
						return true;
					}
					return current.isDamaged();
				})
			);
		},
		async content(event, trigger, player) {
			let num = game.countPlayer(current => {
				if (player.hasZhuSkill("guiming") && current.group == "wu" && current != player) {
					return true;
				}
				return current.isDamaged();
			});
			if (num > 0) {
				trigger.num += num;
			}
			player.addTempSkill("recanshi2");
		},
	},
	recanshi2: {
		sourceSkill: "recanshi",
		mod: {
			aiOrder(player, card, num) {
				if (!get.type(card) == "trick" && get.name(card, player) != "sha") {
					return;
				}
				if (!player.needsToDiscard()) {
					return 0.1;
				}
			},
		},
		trigger: { player: "useCard" },
		forced: true,
		filter(event, player) {
			if (player.countCards("he") == 0) {
				return false;
			}
			if (event.card.name == "sha") {
				return true;
			}
			return get.type(event.card) == "trick";
		},
		autodelay: true,
		async content(event, trigger, player) {
			await player.chooseToDiscard({
				forced: true,
				position: "he",
				ai(card) {
					const player = get.player();
					if (player.hasUseTarget(card)) return 0.1;
					return 20 - get.value(card);
				},
			});
		},
	},
	rechouhai: {
		audio: "chouhai",
		trigger: { player: "damageBegin3" },
		forced: true,
		check() {
			return false;
		},
		filter(event, player) {
			return event.card && event.card.name == "sha" && player.countCards("h") == 0;
		},
		async content(event, trigger, player) {
			trigger.num++;
		},
		ai: {
			neg: true,
			effect: {
				target(card, player, target, current) {
					if (card.name == "sha" && target.countCards("h") == 0) {
						return [1, -2];
					}
				},
			},
		},
	},
	kunfen: {
		audio: 2,
		audioname2: {
			ol_sb_jiangwei: "kunfen_ol_sb_jiangwei",
			pot_weiyan: "kunfen_pot_weiyan",
			pot_weiyan_achieve: "kunfen_pot_weiyan",
			pot_weiyan_fail: "kunfen_pot_weiyan",
		},
		trigger: { player: "phaseJieshuBegin" },
		locked(skill, player) {
			if (!player || !player.storage.kunfen) {
				return true;
			}
			return false;
		},
		direct: true,
		async content(event, trigger, player) {
			let result;
			if (player.storage.kunfen || (get.mode() == "guozhan" && player.hiddenSkills.includes("kunfen"))) {
				if (!player.storage.kunfen) {
					event.skillHidden = true;
				}
				result = await player
					.chooseBool(get.prompt("kunfen"), "失去1点体力，然后摸两张牌")
					.set("ai", function () {
						var player = _status.event.player;
						if (player.hp > 3) {
							return true;
						}
						if (player.hp == 3 && player.countCards("h") < 3) {
							return true;
						}
						if (player.hp == 2 && player.countCards("h") == 0) {
							return true;
						}
						return false;
					})
					.forResult();
			} else {
				event._result = { bool: true };
				result = event._result;
			}
			if (result.bool) {
				player.logSkill("kunfen");
				await player.loseHp();
				await player.draw(2);
			} else {
				event.finish();
			}
		},
		ai: { threaten: 1.5 },
	},
	fengliang: {
		skillAnimation: true,
		animationColor: "thunder",
		juexingji: true,
		audio: 2,
		derivation: "oltiaoxin",
		trigger: { player: "dying" },
		//priority:10,
		forced: true,
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await player.loseMaxHp();
			if (player.hp < 2) {
				await player.recover(2 - player.hp);
			}
			player.storage.kunfen = true;
			player.addSkills("oltiaoxin");
		},
	},
	zhuiji: {
		audio: 2,
		mod: {
			globalFrom(from, to) {
				if (from.hp >= to.hp) {
					return -Infinity;
				}
			},
		},
	},
	oldcihuai: {
		audio: "cihuai",
		trigger: { player: "phaseUseBegin" },
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		check(event, player) {
			return !player.countCards("h", "sha");
		},
		async content(event, trigger, player) {
			player.showHandcards();
			if (!player.hasCards("h", "sha")) {
				player.addTempSkill("oldcihuai2");
			}
		},
	},
	oldcihuai2: {
		group: "oldcihuai3",
		prompt: "视为使用一张杀",
		enable: "chooseToUse",
		viewAs: { name: "sha", isCard: true },
		sourceSkill: "oldcihuai",
		filterCard() {
			return false;
		},
		selectCard: -1,
		ai: {
			presha: true,
			respondSha: true,
		},
	},
	oldcihuai3: {
		trigger: {
			player: ["loseAfter"],
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter", "die"],
		},
		silent: true,
		firstDo: true,
		sourceSkill: "oldcihuai",
		filter(event, player) {
			if (event.name == "die") {
				return true;
			}
			var evt = event.getl(player);
			return evt && evt.hs && evt.hs.length > 0;
		},
		async content(event, trigger, player) {
			player.removeSkill("oldcihuai2");
		},
	},
	cihuai: {
		trigger: { player: "phaseUseBegin" },
		direct: true,
		filter(event, player) {
			return player.countCards("h", "sha") == 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt2("cihuai"), function (card, player, target) {
					return player.canUse({ name: "sha", isCard: true }, target);
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					return get.effect(target, { name: "sha", isCard: true }, player, player);
				})
				.forResult();
			if (result.bool) {
				player.logSkill("cihuai");
				await player.showHandcards();
				await player.useCard({ name: "sha", isCard: true }, result.targets);
			}
		},
		ai: {
			expose: 0.2,
		},
	},
	jilei: {
		trigger: { player: "damageEnd" },
		audio: 2,
		audioname2: { sxrm_caocao: "jilei_sxrm_caocao", tw_sxrm_caocao: "jilei_sxrm_caocao" },
		filter(event) {
			return event.source && event.source.isIn();
		},
		async cost(event, trigger, player) {
			const types = ["basic", "trick", "equip"].map(i => `caoying_${i}`);
			const { bool, links } = await player
				.chooseButton([get.prompt2(event.skill, trigger.source), [types, "vcard"]])
				.set("ai", button => {
					const type = button.link[2].slice(8),
						{ player, source } = get.event();
					if (get.attitude(player, source) > 0) {
						return 0;
					}
					if (source.getStorage("jilei2").includes(type)) {
						return 0;
					}
					if (
						type == "trick" &&
						source.countCards("h", card => {
							return get.type(card, null, source) == "trick" && source.hasValueTarget(card);
						})
					) {
						return 3;
					}
					return ["equip", "trick", "basic"].indexOf(type);
				})
				.set("source", trigger.source)
				.forResult();
			event.result = {
				bool: bool,
				targets: [trigger.source],
				cost_data: links,
			};
		},
		async content(event, trigger, player) {
			const type = event.cost_data[0][2].slice(8);
			player.popup(get.translation(type) + "牌");
			trigger.source.addTempSkill("jilei2", { player: "phaseBegin" });
			trigger.source.markAuto("jilei2", type);
		},
		ai: {
			maixie_defend: true,
			threaten: 0.7,
		},
	},
	jilei2: {
		charlotte: true,
		intro: {
			content(storage) {
				return "不能使用、打出或弃置" + get.translation(storage) + "牌";
			},
		},
		init(player, skill) {
			if (!player.storage[skill]) {
				player.storage[skill] = [];
			}
		},
		mark: true,
		onremove: true,
		mod: {
			cardDiscardable(card, player) {
				if (player.storage.jilei2.includes(get.type(card, "trick"))) {
					return false;
				}
			},
			cardEnabled(card, player) {
				if (player.storage.jilei2.includes(get.type(card, "trick"))) {
					var hs = player.getCards("h"),
						cards = [card];
					if (Array.isArray(card.cards)) {
						cards.addArray(card.cards);
					}
					for (var i of cards) {
						if (hs.includes(i)) {
							return false;
						}
					}
				}
			},
			cardRespondable(card, player) {
				if (player.storage.jilei2.includes(get.type(card, "trick"))) {
					var hs = player.getCards("h"),
						cards = [card];
					if (Array.isArray(card.cards)) {
						cards.addArray(card.cards);
					}
					for (var i of cards) {
						if (hs.includes(i)) {
							return false;
						}
					}
				}
			},
			cardSavable(card, player) {
				if (player.storage.jilei2.includes(get.type(card, "trick"))) {
					var hs = player.getCards("h"),
						cards = [card];
					if (Array.isArray(card.cards)) {
						cards.addArray(card.cards);
					}
					for (var i of cards) {
						if (hs.includes(i)) {
							return false;
						}
					}
				}
			},
		},
	},
	danlao: {
		audio: 2,
		filter(event, player) {
			return (event.card.name == "sha" || get.type(event.card) == "trick") && event.targets && event.targets.length > 1;
		},
		check(event, player) {
			return event.getParent().excluded.includes(player) || get.tag(event.card, "multineg") || get.effect(player, event.card, event.player, player) <= 0;
		},
		trigger: { target: "useCardToTargeted" },
		async content(event, trigger, player) {
			trigger.getParent().excluded.add(player);
			player.draw();
		},
		ai: {
			effect: {
				target(card) {
					if (get.type(card) != "trick") {
						return;
					}
					if (card.name == "tiesuo") {
						return [0, 0];
					}
					if (card.name == "yihuajiemu") {
						return [0, 1];
					}
					if (get.tag(card, "multineg")) {
						return [0, 2];
					}
				},
			},
		},
	},
	taichen: {
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return player.canUse("sha", target);
		},
		async content(event, trigger, player) {
			await player.loseHp();
			await player.useCard({ name: "sha", isCard: true }, event.target, false);
		},
		ai: {
			order: 1,
			result: {
				target(player, target) {
					if (player.hp > 2 && player.hp > target.hp && target.countCards("he") < 4) {
						return get.effect(target, { name: "sha" }, player, target);
					}
					return 0;
				},
			},
		},
	},
	naman: {
		audio: 2,
		trigger: { global: "respondAfter" },
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			if (event.player == player) {
				return false;
			}
			if (event.cards) {
				for (var i = 0; i < event.cards.length; i++) {
					if (get.position(event.cards[i], true) == "o") {
						return true;
					}
				}
			}
			return false;
		},
		frequent: true,
		async content(event, trigger, player) {
			const cards = trigger.cards.slice(0);
			for (let i = 0; i < cards.length; i++) {
				if (get.position(cards[i], true) !== "o") {
					cards.splice(i--, 1);
				}
			}
			game.delay(0.5);
			player.gain({ cards, animate: "gain2" });
		},
	},
	xiemu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.countCards("h", "sha") > 0;
		},
		filterCard: { name: "sha" },
		check(card) {
			return 6 - get.value(card);
		},
		async content(event, trigger, player) {
			let list = game
				.filterPlayer()
				.map(current => current.group)
				.unique();
			if (player.storage.xiemu2) {
				list.removeArray(player.storage.xiemu2);
			}
			const list2 = list.slice(0);
			list2.sort(function (a, b) {
				return lib.skill.xiemu.count(b) - lib.skill.xiemu.count(a);
			});
			const result = await player
				.chooseControl(list)
				.set("prompt", "请选择一个势力")
				.set("ai", function () {
					return _status.event.group;
				})
				.set("group", list2[0])
				.forResult();
			player.popup(result.control + 2, get.groupnature(result.control));
			game.log(player, "选择了", "#g" + get.translation(result.control + 2));
			player.addTempSkill("xiemu2", { player: "phaseBegin" });
			player.storage.xiemu2.add(result.control);
			player.updateMarks("xiemu2");
		},
		ai: {
			order: 1,
			result: { player: 1 },
		},
		count(group) {
			var player = _status.event.player;
			return game.countPlayer(function (current) {
				return current != player && current.group == group && get.attitude(current, player) < 0;
			});
		},
	},
	xiemu2: {
		onremove: true,
		mark: true,
		forced: true,
		audio: "xiemu",
		sourceSkill: "xiemu",
		intro: {
			content(storage) {
				return "已指定" + get.translation(storage) + "势力";
			},
		},
		trigger: {
			target: "useCardToTargeted",
		},
		init(player) {
			if (!player.storage.xiemu2) {
				player.storage.xiemu2 = [];
			}
		},
		filter(event, player) {
			if (!player.storage.xiemu2) {
				return false;
			}
			if (get.color(event.card) != "black") {
				return false;
			}
			if (!event.player) {
				return false;
			}
			if (event.player == player || !player.storage.xiemu2.includes(event.player.group)) {
				return false;
			}
			return true;
		},
		async content(event, trigger, player) {
			player.draw(2);
		},
	},
	oldxiemu: {
		audio: "xiemu",
		trigger: { target: "useCardToTargeted" },
		filter(event, player) {
			if (get.color(event.card) != "black") {
				return false;
			}
			if (!event.player) {
				return false;
			}
			if (event.player == player) {
				return false;
			}
			if (get.mode() != "guozhan") {
				return false;
			}
			return player.countCards("h", "sha") > 0;
		},
		direct: true,
		async content(event, trigger, player) {
			const next = player.chooseToDiscard("协穆：是否弃置一张杀并摸两张牌？", { name: "sha" });
			next.set("ai", function (card) {
				return 9 - get.value(card);
			});
			next.logSkill = "xiemu";
			const result = await next.forResult();
			if (result.bool) {
				await player.draw(2);
			}
		},
		ai: {
			effect: {
				target_use(card, player, target) {
					if (get.color(card) == "black" && target.countCards("h") > 0) {
						return [1, 0.5];
					}
				},
			},
		},
	},
	spmengjin: {
		trigger: { player: "shaBegin" },
		filter(event, player) {
			return event.target.countCards("he") > 0;
		},
		direct: true,
		async content(event, trigger, player) {
			const att = get.attitude(player, trigger.target);
			const next = player.choosePlayerCard(get.prompt("spmengjin", trigger.target), "he", trigger.target);
			next.ai = function (button) {
				var val = get.buttonValue(button);
				if (att > 0) {
					return -val;
				}
				return val;
			};
			const result = await next.forResult();
			if (result.bool) {
				const discardNext = trigger.target.discard(result.links);
				player.logSkill("spmengjin", trigger.target);
				trigger.target.addTempSkill("mengjin2", "shaAfter");
				await discardNext;
			}
		},
		ai: {
			expose: 0.2,
		},
	},
	fenxun_old: {
		audio: 2,
		trigger: { player: "shaBefore" },
		direct: true,
		filter(event, player) {
			return event.targets.length == 1;
		},
		position: "he",
		async content(event, trigger, player) {
			const result = await player
				.chooseCardTarget({
					filterCard: lib.filter.cardDiscardable,
					filterTarget(card, player, target) {
						var trigger = _status.event.getTrigger();
						return lib.filter.targetEnabled(trigger.card, player, target) && target != trigger.targets[0];
					},
					ai1(card) {
						return 6 - get.value(card);
					},
					ai2(target) {
						var trigger = _status.event.getTrigger();
						var player = _status.event.player;
						return get.effect(target, trigger.card, player, player);
					},
					prompt: get.prompt2("fenxun"),
				})
				.forResult();
			if (result.bool) {
				const discardNext = player.discard(result.cards);
				trigger.targets.push(result.targets[0]);
				player.logSkill("fenxun", result.targets);
				await discardNext;
			}
		},
	},
	rezhoufu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		filterCard: true,
		filterTarget(card, player, target) {
			return target != player && !target.getExpansions("rezhoufu_judge").length;
		},
		check(card) {
			return 6 - get.value(card);
		},
		position: "he",
		discard: false,
		lose: false,
		delay: false,
		async content(event, trigger, player) {
			const { target, cards } = event;
			target.addToExpansion({ cards, source: player, animate: "give", gaintag: ["rezhoufu_judge"] });
			target.addSkill("rezhoufu_judge");
		},
		ai: {
			order: 1,
			result: {
				target: -1,
			},
		},
		group: ["rezhoufu_losehp"],
		subSkill: {
			judge: {
				audio: "rezhoufu",
				init: player => {
					player.storage.rezhoufu_judge_markcount = 0;
				},
				onremove: player => {
					delete player.storage.rezhoufu_judge_markcount;
					let cards = player.getExpansions("rezhoufu_judge");
					if (cards.length) {
						player.loseToDiscardpile(cards);
					}
				},
				intro: {
					content: "expansion",
				},
				trigger: { player: "judgeBefore" },
				forced: true,
				charlotte: true,
				filter(event, player) {
					return !event.directresult && player.getExpansions("rezhoufu_judge").length;
				},
				async content(event, trigger, player) {
					trigger.directresult = player.getExpansions("rezhoufu_judge")[0];
					player.storage.rezhoufu_judge_markcount = 0;
				},
			},
			losehp: {
				audio: "rezhoufu",
				trigger: { global: "phaseEnd" },
				forced: true,
				filter(event, player) {
					return game.hasPlayer(function (current) {
						return current.hasHistory("lose", function (evt) {
							if (!evt || !evt.xs || !evt.xs.length) {
								return false;
							}
							for (var i in evt.gaintag_map) {
								if (evt.gaintag_map[i].includes("rezhoufu_judge")) {
									return true;
								}
							}
							return false;
						});
					});
				},
				logTarget(current) {
					return game
						.filterPlayer(function (current) {
							return current.hasHistory("lose", function (evt) {
								if (!evt || !evt.xs || !evt.xs.length) {
									return false;
								}
								for (var i in evt.gaintag_map) {
									if (evt.gaintag_map[i].includes("rezhoufu_judge")) {
										return true;
									}
								}
								return false;
							});
						})
						.sortBySeat();
				},
				async content(event, trigger, player) {
					const targets = game
						.filterPlayer(current => {
							return current.hasHistory("lose", evt => {
								if (!evt || !evt.xs || !evt.xs.length) {
									return false;
								}
								for (const i in evt.gaintag_map) {
									if (evt.gaintag_map[i].includes("rezhoufu_judge")) {
										return true;
									}
								}
								return false;
							});
						})
						.sortBySeat();
					while (targets.length) {
						targets.shift().loseHp();
					}
				},
			},
		},
	},
	reyingbing: {
		audio: 2,
		trigger: { global: "useCard" },
		forced: true,
		filter(event, player) {
			var cards = event.player.getExpansions("rezhoufu_judge");
			return cards.length && get.color(cards[0]) == get.color(event.card);
		},
		logTarget: "player",
		async content(event, trigger, player) {
			await player.draw();
			trigger.player.storage.rezhoufu_judge_markcount++;
			if (trigger.player.storage.rezhoufu_judge_markcount >= 2) {
				const cards = trigger.player.getExpansions("rezhoufu_judge");
				const next = player.gain(cards, trigger.player, "give", "bySelf");
				trigger.player.removeSkill("rezhoufu_judge");
				await next;
			} else {
				trigger.player.markSkill("rezhoufu_judge");
			}
		},
		ai: {
			combo: "rezhoufu",
		},
	},
	kuiwei: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		check(event, player) {
			if (player.isTurnedOver()) {
				return true;
			}
			var num = game.countPlayer(function (current) {
				return current.getEquip(1);
			});
			return num > 1;
		},
		async content(event, trigger, player) {
			await player.turnOver();
			const num = game.countPlayer(function (current) {
				return current.getEquips(1).length;
			});
			const next = player.draw(2 + num);
			player.addSkill("kuiwei2");
			await next;
		},
	},
	kuiwei2: {
		trigger: { player: "phaseDrawBegin" },
		forced: true,
		audio: false,
		sourceSkill: "kuiwei",
		async content(event, trigger, player) {
			const num = game.countPlayer(current => {
				return current.getEquips(1).length;
			});
			if (num >= player.countCards("he")) {
				player.discard({ cards: player.getCards("he") });
			} else if (num) {
				player.chooseToDiscard({ position: "he", selectCard: num, forced: true });
			}
			player.removeSkill("kuiwei2");
		},
	},
	yanzheng: {
		enable: "chooseToUse",
		audio: 2,
		filter(event, player) {
			return player.hp < player.countCards("h") && player.countCards("e") > 0;
		},
		viewAsFilter(player) {
			return player.hp < player.countCards("h") && player.countCards("e") > 0;
		},
		filterCard: true,
		position: "e",
		viewAs: { name: "wuxie" },
		prompt: "将一张装备区内的牌当无懈可击使用",
		check(card) {
			return 8 - get.equipValue(card);
		},
		threaten: 1.2,
	},
	tongji: {
		global: "tongji_disable",
		audio: 2,
		trigger: { global: "useCard1" },
		forced: true,
		filter(event, player) {
			return event.targets.includes(player) && player != event.player && event.card.name == "sha" && player.hp < player.countCards("h");
		},
		async content(event, trigger, player) {},
		ai: { neg: true },
		gainable: true,
		subSkill: {
			disable: {
				mod: {
					targetEnabled(card, player, target) {
						if (card.name == "sha") {
							if (player.hasSkill("tongji")) {
								return;
							}
							if (target.hasSkill("tongji")) {
								return;
							}
							if (
								game.hasPlayer(function (current) {
									return current.hasSkill("tongji") && current.hp < current.countCards("h") && player.inRange(current);
								})
							) {
								return false;
							}
						}
					},
				},
			},
		},
	},
	wangzun: {
		audio: 2,
		audioname: ["old_yuanshu"],
		trigger: { global: "phaseZhunbeiBegin" },
		check(event, player) {
			var att = get.attitude(player, event.player);
			return !game.hasPlayer(function (current) {
				return get.attitude(player, current) < att;
			});
		},
		filter(event, player) {
			return event.player != player && !player.storage.wangzun;
		},
		logTarget: "player",
		async content(event, trigger, player) {
			player.draw();
			player.markSkill("wangzun");
			player.storage.wangzun = trigger.player;
			trigger.player.addTempSkill("wangzun3");
		},
		ai: {
			expose: 0.2,
		},
		intro: {
			content: "player",
		},
		group: "wangzun2",
	},
	wangzun2: {
		trigger: { player: "phaseZhunbeiBegin" },
		silent: true,
		sourceSkill: "wangzun",
		async content(event, trigger, player) {
			player.unmarkSkill("wangzun");
			player.storage.wangzun = null;
		},
	},
	wangzun3: {
		mod: {
			maxHandcard(player, num) {
				return num - 1;
			},
		},
	},
	kaikang: {
		audio: 2,
		trigger: { global: "useCardToTargeted" },
		filter(event, player) {
			return event.card.name == "sha" && get.distance(player, event.target) <= 1 && event.target.isIn();
		},
		check(event, player) {
			return get.attitude(player, event.target) >= 0;
		},
		preHidden: true,
		logTarget: "target",
		async content(event, trigger, player) {
			const drawNext = player.draw();
			if (trigger.target != player) {
				const result = await player
					.chooseCard(true, "he", "交给" + get.translation(trigger.target) + "一张牌")
					.set("ai", function (card) {
						if (get.position(card) == "e") {
							return -1;
						}
						if (card.name == "shan") {
							return 1;
						}
						if (get.type(card) == "equip") {
							return 0.5;
						}
						return 0;
					})
					.forResult();
				const giveNext = player.give(result.cards, trigger.target, "give");
				const delayNext = game.delay();
				event.card = result.cards[0];
				await giveNext;
				await delayNext;
				if (trigger.target.getCards("h").includes(event.card) && get.type(event.card) == "equip") {
					await trigger.target.chooseUseTarget(event.card);
				}
			} else {
				event.finish();
				await drawNext;
			}
		},
		ai: {
			threaten: 1.1,
		},
	},
	liangzhu: {
		audio: 2,
		trigger: { global: "recoverAfter" },
		direct: true,
		filter(event, player) {
			return event.player.isPhaseUsing();
		},
		async content(event, trigger, player) {
			let result;
			if (player == trigger.player) {
				result = await player
					.chooseControl("摸一张", "摸两张", "cancel2", function () {
						return "摸两张";
					})
					.set("prompt", get.prompt2("liangzhu"))
					.forResult();
				event.single = true;
			} else {
				result = await player
					.chooseTarget(get.prompt2("liangzhu"), function (card, player, target) {
						return target == _status.event.player || target == _status.event.target;
					})
					.set("target", trigger.player)
					.set("ai", function (target) {
						var player = _status.event.player;
						if (player == target) {
							return 1;
						}
						return get.attitude(player, target) - 1.5;
					})
					.forResult();
			}
			if (event.single) {
				if (result.control != "cancel2") {
					player.logSkill("liangzhu", player);
					if (result.control == "摸一张") {
						await player.draw();
					} else {
						await player.draw(2);
						if (!player.storage.liangzhu) {
							player.storage.liangzhu = [];
						}
						player.storage.liangzhu.add(player);
					}
				}
			} else if (result.bool) {
				const target = result.targets[0];
				player.logSkill("liangzhu", target);
				if (target == player) {
					await target.draw();
				} else {
					await target.draw(2);
					if (target.storage.liangzhu) {
						target.storage.liangzhu.add(player);
					} else {
						target.storage.liangzhu = [player];
					}
				}
			}
		},
		ai: {
			expose: 0.1,
		},
	},
	fanxiang: {
		skillAnimation: true,
		animationColor: "fire",
		audio: 2,
		juexingji: true,
		derivation: "xiaoji",
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return game.hasPlayer(function (current) {
				return current.storage.liangzhu?.includes(player) && current.isDamaged();
			});
		},
		forced: true,
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			player.gainMaxHp();
			player.recover();
			player.changeSkills(["xiaoji"], ["liangzhu"]);
		},
		ai: {
			combo: "liangzhu",
		},
	},
	mingshi: {
		audio: 2,
		trigger: { player: "damageBegin3" },
		direct: true,
		filter(event, player) {
			return event.source && event.source.hp > player.hp;
		},
		async content(event, trigger, player) {
			const next = player.chooseToDiscard(get.prompt2("mingshi"), { color: "black" });
			next.set("ai", function (card) {
				return 9 - get.value(card);
			});
			next.set("logSkill", "mingshi");
			const result = await next.forResult();
			if (result.bool) {
				trigger.num--;
			}
		},
		ai: {
			threaten: 0.8,
		},
	},
	lirang: {
		audio: 2,
		trigger: {
			player: "loseAfter",
			global: "loseAsyncAfter",
		},
		filter(event, player) {
			if (!game.hasPlayer(current => current != player)) {
				return false;
			}
			if (event.type != "discard" || event.getlx === false) {
				return false;
			}
			var evt = event.getl(player);
			if (!evt || !evt.cards2) {
				return false;
			}
			for (var i = 0; i < evt.cards2.length; i++) {
				if (get.position(evt.cards2[i]) == "d") {
					return true;
				}
			}
			return false;
		},
		async cost(event, trigger, player) {
			if (trigger.delay == false) {
				await game.delay();
			}
			const cards = trigger.getl(player)?.cards2?.filterInD("od"),
				give_map = {};
			if (_status.connectMode) {
				game.broadcastAll(function () {
					_status.noclearcountdown = true;
				});
			}
			do {
				const result =
					cards.length > 1
						? await player
								.chooseButtonTarget({
									createDialog: [`礼让：是否分配本次弃置的牌？`, cards],
									selectButton: [1, Infinity],
									cardsx: cards,
									filterTarget: lib.filter.notMe,
									ai1(button) {
										return get.value(button.link);
									},
									canHidden: true,
									ai2(target) {
										const player = get.player();
										const card = ui.selected.buttons[0].link;
										if (card) {
											return get.value(card, target) * get.attitude(player, target);
										}
										return 1;
									},
								})
								.set("allowChooseAll", true)
								.setHiddenSkill("lirang")
								.forResult()
						: await player
								.chooseTarget(`礼让：是否令一名角色获得${get.translation(cards)}？`, lib.filter.notMe)
								.set("ai", target => {
									const att = get.attitude(_status.event.player, target);
									if (_status.event.enemy) {
										return -att;
									} else if (att > 0) {
										return att / (1 + target.countCards("h"));
									} else {
										return att / 100;
									}
								})
								.setHiddenSkill("lirang")
								.set("enemy", get.value(cards[0], player, "raw") < 0)
								.forResult();
				if (result?.bool) {
					if (!result.links?.length) {
						result.links = cards.slice(0);
					}
					cards.removeArray(result.links);
					let id = result.targets[0]?.playerid;
					if (!give_map[id]) {
						give_map[id] = [];
					}
					give_map[id].addArray(result.links);
				} else {
					break;
				}
			} while (cards.length > 0);
			if (_status.connectMode) {
				game.broadcastAll(function () {
					delete _status.noclearcountdown;
					game.stopCountChoose();
				});
			}
			const targets = [],
				lose_list = [];
			for (let i in give_map) {
				let source = (_status.connectMode ? lib.playerOL : game.playerMap)[i];
				lose_list.push([source, give_map[i]]);
				targets.push(source);
			}
			event.result = {
				bool: targets.length > 0,
				targets: targets?.sortBySeat(),
				cost_data: lose_list,
			};
		},
		async content(event, trigger, player) {
			await game
				.loseAsync({
					gain_list: event.cost_data,
					giver: player,
					animate: "gain2",
				})
				.setContent("gaincardMultiple");
		},
		ai: {
			expose: 0.1,
			effect: {
				target(card, player, target, current) {
					if (target.hasFriend() && get.tag(card, "discard")) {
						if (current < 0) {
							return 0;
						}
						return [1, 1];
					}
				},
			},
		},
	},
	moukui: {
		audio: 2,
		audioname: ["sp_mushun"],
		trigger: { player: "useCardToPlayered" },
		filter(event, player) {
			return event.card.name === "sha";
		},
		async cost(event, trigger, player) {
			const controls = ["draw_card"];
			if (trigger.target.countCards("he") > 0) {
				controls.push("discard_card");
			}
			controls.push("cancel2");
			const result = await player
				.chooseControl({
					prompt: get.prompt2(event.skill, trigger.target),
					controls,
					ai() {
						const trigger = get.event().getTrigger();
						const player = get.player();
						if (trigger.target.countCards("he") && get.attitude(_status.event.player, trigger.target) < 0) {
							return "discard_card";
						}
						const num = Math.min(player.getCardUsable("sha"), player.countCards("hs", i => get.name(i) === "sha") + 1);
						if (!player.hasCard(i => get.value(i) > 6 + num, "e")) {
							return "draw_card";
						}
						return "cancel2";
					},
				})
				.forResult();
			event.result = {
				bool: result.control != "cancel2",
				targets: [trigger.target],
				cost_data: result.control,
			};
		},
		async content(event, trigger, player) {
			const result = event.cost_data;
			if (result === "draw_card") {
				await player.draw();
			} else if (trigger.target.countCards("he")) {
				await player.discardPlayerCard(trigger.target, "he", true);
			}
			player.addTempSkill(event.name + "_conseq");
			player.markAuto(event.name + "_conseq", [[trigger.card, trigger.target]]);
		},
		ai: { expose: 0.1 },
		subSkill: {
			conseq: {
				charlotte: true,
				onremove: true,
				trigger: { player: "shaMiss" },
				filter(event, player) {
					if (!player.getStorage("moukui_conseq").some(([card, target]) => event.card == card && event.target == target)) {
						return false;
					}
					return player.countCards("he") > 0;
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const list = player.getStorage(event.name).filter(([card, target]) => trigger.card == card && trigger.target == target);
					player.unmarkAuto(event.name, list);
					if (!player.getStorage(event.name).length) {
						player.removeSkill(event.name);
					}
					const { target } = trigger;
					target.line(player, "green");
					await target.discardPlayerCard(player, true);
				},
			},
		},
	},
	shenxian: {
		audio: 2,
		trigger: { global: ["loseAfter", "loseAsyncAfter"] },
		filter(event, player) {
			if (event.type != "discard" || _status.currentPhase == player || event.getlx === false) {
				return false;
			}
			if (event.name == "lose" && event.player == player) {
				return false;
			}
			if (player.hasSkill("shenxian2")) {
				return false;
			}
			var cards = event.cards.slice(0);
			var evt = event.getl(player);
			if (evt && evt.cards) {
				cards.removeArray(evt.cards);
			}
			for (var i = 0; i < cards.length; i++) {
				if (get.type(cards[i], null, event.hs && event.hs.includes(cards[i]) ? event.player : false) == "basic" && cards[i].original != "j") {
					return true;
				}
			}
			return false;
		},
		frequent: true,
		preHidden: true,
		async content(event, trigger, player) {
			if (trigger.delay == false) {
				await game.delay();
			}
			const drawNext = player.draw();
			if (event.name == "shenxian") {
				player.addTempSkill("shenxian2");
			}
			await drawNext;
		},
		ai: {
			threaten: 1.5,
		},
	},
	shenxian2: { charlotte: true },
	qiangwu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		async content(event, trigger, player) {
			const result = await player
				.judge(card => {
					if (
						game.hasPlayer(cur => {
							return get.event().player.canUse("sha", cur);
						})
					) {
						return get.number(card);
					}
					return 1 / get.number(card);
				})
				.forResult();
			player.storage.qiangwu = result.number;
			player.addTempSkill("qiangwu3", "phaseUseEnd");
		},
		ai: {
			result: {
				player: 1,
			},
			order: 11,
		},
	},
	qiangwu3: {
		mod: {
			targetInRange(card, player) {
				if (card.name == "sha") {
					const num = get.number(card);
					if (num == "unsure" || num < player.storage.qiangwu) {
						return true;
					}
				}
			},
			cardUsable(card, player) {
				if (card.name == "sha") {
					const num = get.number(card);
					if (num == "unsure" || num > player.storage.qiangwu) {
						return true;
					}
				}
			},
		},
		trigger: { player: "useCard1" },
		sourceSkill: "qiangwu",
		filter(event, player) {
			if (_status.currentPhase == player && event.card.name == "sha" && get.number(event.card) > player.storage.qiangwu && event.addCount !== false) {
				return true;
			}
			return false;
		},
		forced: true,
		popup: false,
		firstDo: true,
		async content(event, trigger, player) {
			trigger.addCount = false;
			if (player.stat[player.stat.length - 1].card.sha > 0) {
				player.stat[player.stat.length - 1].card.sha--;
			}
		},
	},
	zhendu: {
		audio: 2,
		trigger: { global: "phaseUseBegin" },
		filter(event, player) {
			return /*(get.mode()!='guozhan'||event.player!=player)&&*/ event.player.isIn() && player.countCards("h") > 0 && event.player.hasUseTarget({ name: "jiu" }, null, event);
		},
		direct: true,
		preHidden: true,
		async content(event, trigger, player) {
			let nono = Math.abs(get.attitude(player, trigger.player)) < 3;
			if (player == trigger.player || get.damageEffect(trigger.player, player, player) <= 0 || !trigger.player.hasUseTarget({ name: "jiu" }, null, trigger)) {
				nono = true;
			} else if (trigger.player.hp > 2) {
				nono = true;
			} else if (trigger.player.hp > 1 && player.countCards("h") < 3 && trigger.player.canUse("sha", player) && !player.countCards("h", "shan") && trigger.player.countCards("h") >= 3) {
				nono = true;
			}
			const next = player.chooseToDiscard(get.prompt2("zhendu", trigger.player));
			next.set("ai", function (card) {
				if (_status.event.nono) {
					return -1;
				}
				return 7 - get.useful(card);
			});
			next.set("logSkill", ["zhendu", trigger.player]);
			next.set("nono", nono);
			next.setHiddenSkill("zhendu");
			let result = await next.forResult();
			if (result.bool) {
				const childResult = await trigger.player.chooseUseTarget({ name: "jiu" }, true, "noTargetDelay", "nodelayx").forResult();
				if (childResult) {
					result = childResult;
				}
			} else {
				event.finish();
				return;
			}
			if (result.bool && trigger.player != player) {
				await trigger.player.damage();
			}
		},
		ai: {
			threaten: 2,
			expose: 0.3,
		},
	},
	qiluan: {
		audio: "qiluan2",
		preHidden: true,
		trigger: { global: "phaseEnd" },
		frequent: true,
		filter(event, player) {
			return game.hasPlayer2(function (current) {
				return current.getStat("kill") > 0;
			});
		},
		prompt(event, player) {
			var num = game.countPlayer2(function (current) {
				return (current.getStat("kill") || 0) * (current == player ? 3 : 1);
			});
			return get.prompt("qiluan") + "（可摸" + get.cnNumber(num) + "张牌）";
		},
		async content(event, trigger, player) {
			//if(get.mode()=='guozhan'){
			//	player.draw(3);
			//}
			//else{
			player.draw(
				game.countPlayer2(current => {
					return (current.getStat("kill") || 0) * (current === player ? 3 : 1);
				})
			);
			//}
		},
		subSkill: {
			draw: {
				audio: "qiluan2",
				trigger: { global: "dieAfter" },
				frequent: true,
				filter(event, player) {
					return /*get.mode()!='guozhan'&&*/ player != event.source;
				},
				async content(event, trigger, player) {
					player.draw();
				},
			},
		},
	},
	qiluan2: {
		audio: 2,
	},
	zniaoxiang: {
		audio: 2,
		trigger: { player: "useCardToPlayered" },
		forced: true,
		filter(event, player) {
			return event.card.name == "sha" && !event.getParent().directHit.includes(event.target);
		},
		//priority:-1,
		logTarget: "target",
		async content(event, trigger, player) {
			const id = trigger.target.playerid;
			const map = trigger.getParent().customArgs;
			if (!map[id]) {
				map[id] = {};
			}
			if (typeof map[id].shanRequired === "number") {
				map[id].shanRequired++;
			} else {
				map[id].shanRequired = 2;
			}
		},
	},
	shangyi: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return player != target && target.countCards("h");
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCardButton(event.target, event.target.getCards("h"))
				.set("filterButton", function (button) {
					return get.color(button.link) == "black";
				})
				.forResult();
			if (result.bool) {
				await event.target.discard(result.links[0]);
			}
		},
		ai: {
			order: 11,
			result: {
				target(player, target) {
					return -target.countCards("h");
				},
			},
			threaten: 1.1,
		},
	},
	shengxi: {
		trigger: { player: "phaseDiscardBegin" },
		frequent: true,
		filter(event, player) {
			return !player.getStat("damage");
		},
		async content(event, trigger, player) {
			player.draw(2);
		},
		audio: 2,
		audioname: ["liushan"],
	},
	shoucheng: {
		init(player) {
			game.addGlobalSkill("shoucheng_draw", player);
		},
		onremove: () => {
			if (!game.hasPlayer(i => i.hasSkill("shoucheng", null, null, false), true)) {
				game.removeGlobalSkill("shoucheng_draw");
			}
		},
		trigger: {
			global: ["equipAfter", "addJudgeAfter", "loseAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		audio: 2,
		direct: true,
		filter(event, player) {
			return game.hasPlayer(function (current) {
				if (current == _status.currentPhase) {
					return false;
				}
				var evt = event.getl(current);
				return evt && evt.hs && evt.hs.length && current.countCards("h") == 0;
			});
		},
		async content(event, trigger, player) {
			event.list = game
				.filterPlayer(function (current) {
					if (current == _status.currentPhase) {
						return false;
					}
					var evt = trigger.getl(current);
					return evt && evt.hs && evt.hs.length;
				})
				.sortBySeat(_status.currentPhase);
			while (true) {
				const target = event.list.shift();
				event.target = target;
				if (target.isIn() && target.countCards("h") == 0) {
					const result = await player
						.chooseBool(get.prompt2("shoucheng", target))
						.set("ai", function () {
							return get.attitude(_status.event.player, _status.event.getParent().target) > 0;
						})
						.forResult();
					if (result.bool) {
						player.logSkill(event.name, target);
						if (player !== target && (get.mode() !== "identity" || player.identity !== "nei")) {
							player.addExpose(0.15);
						}
						await target.draw();
					}
				}
				if (!event.list.length) {
					break;
				}
			}
		},
		ai: {
			threaten: 1.3,
		},
		subSkill: {
			draw: {
				trigger: { player: "dieAfter" },
				filter(event, player) {
					return !game.hasPlayer(current => {
						return current.hasSkill("shoucheng", null, null, false);
					}, true);
				},
				async content(event, trigger, player) {
					game.removeGlobalSkill("shoucheng_draw");
				},
				ai: {
					noh: true,
					skillTagFilter(player, tag, arg) {
						if (player === _status.currentPhase || player.countCards("h") !== 1) {
							return false;
						}
						return game.hasPlayer(current => {
							return current.hasSkill("shoucheng") && player.isFriendOf(current);
						});
					},
				},
			},
		},
	},
	hengzheng: {
		audio: 2,
		trigger: { player: "phaseDrawBegin1" },
		preHidden: true,
		filter(event, player) {
			return !event.numFixed && (player.hp == 1 || player.countCards("h") == 0);
		},
		check(event, player) {
			var num = game.countPlayer(function (current) {
				if (current.countCards("he") && current != player && get.attitude(player, current) <= 0) {
					return true;
				}
				if (current.countCards("j") && current != player && get.attitude(player, current) > 0) {
					return true;
				}
			});
			return num >= 2;
		},
		async content(event, trigger, player) {
			const targets = game.filterPlayer();
			targets.remove(player);
			targets.sort(lib.sort.seat);
			event.targets = targets;
			event.num = 0;
			trigger.changeToZero();
			player.line(targets, "green");
			while (event.num < event.targets.length) {
				if (event.targets[event.num].countCards("hej")) {
					await player.gainPlayerCard(event.targets[event.num], "hej", true);
				}
				event.num++;
			}
		},
		ai: {
			noh: true,
			skillTagFilter(player, tag) {
				if (tag == "noh") {
					if (player.countCards("h") != 1) {
						return false;
					}
				}
			},
			threaten(player, target) {
				if (target.hp == 1) {
					return 2.5;
				}
				return 1;
			},
		},
	},
	yongjue: {
		audio: 2,
		trigger: { global: "useCardAfter" },
		usable: 1,
		filter(event, player) {
			if (event.card.name != "sha") {
				return false;
			}
			if (event.player == player) {
				return false;
			}
			if (event.targets.includes(player)) {
				return false;
			}
			if (event.cards) {
				for (var i = 0; i < event.cards.length; i++) {
					if (get.position(event.cards[i], true) == "o") {
						return true;
					}
				}
			}
			return false;
		},
		frequent: true,
		async content(event, trigger, player) {
			const cards = trigger.cards.slice(0);
			for (let i = 0; i < cards.length; i++) {
				if (get.position(cards[i], true) !== "o") {
					cards.splice(i--, 1);
				}
			}
			player.gain({ cards, animate: "gain2" });
		},
	},
	
	
	fenming: {
		audio: 2,
		trigger: { player: "phaseJieshuBegin" },
		check(event, player) {
			const num = game.countPlayer(function (current) {
				if (current.isLinked() && current.countCards("he")) {
					return get.effect(current, { name: "guohe_copy2" }, player, player);
				}
			});
			return num > 0;
		},
		filter(event, player) {
			return player.isLinked();
		},
		preHidden: true,
		prompt: "是否发动【奋命】？",
		logTarget(event, player) {
			return game.filterPlayer(function (current) {
				if (current.isLinked() && current.countCards("he")) {
					return true;
				}
			});
		},
		async content(event, trigger, player) {
			event.targets = game.filterPlayer(function (current) {
				if (current.isLinked() && current.countCards("he")) {
					return true;
				}
			});
			event.num = 0;
			event.targets.sort(lib.sort.seat);
			while (event.num < event.targets.length) {
				const target = event.targets[event.num];
				if (player == target) {
					await player.chooseToDiscard(true, "he");
				} else {
					await player.discardPlayerCard(true, "he", target);
				}
				event.num++;
			}
		},
	},
	duanxie: {
		enable: "phaseUse",
		usable: 1,
		audio: 2,
		filter(event, player) {
			return game.hasPlayer(function (current) {
				return current != player && !current.isLinked();
			});
		},
		filterTarget(card, player, target) {
			return player != target && !target.isLinked();
		},
		selectTarget() {
			return [1, Math.max(1, _status.event.player.getDamagedHp())];
		},
		async content(event, trigger, player) {
			const { target } = event;
			if (!target.isLinked()) {
				target.link();
			}
		},
		async contentAfter(event, trigger, player) {
			if (!player.isLinked()) {
				player.link();
			}
		},
		ai: {
			result: {
				player(player) {
					return player.isLinked() ? 0 : -0.8;
				},
				target(player, target) {
					return get.effect(target, { name: "tiesuo" }, player, target) / get.attitude(target, target);
				},
			},
			order: 2,
			expose: 0.3,
			effect: {
				target(card) {
					if (card.name == "tiesuo") {
						return 0.5;
					}
				},
			},
		},
	},
	xiaoguo: {
		audio: 2,
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player.isIn() && event.player != player && player.countCards("h");
		},
		direct: true,
		async content(event, trigger, player) {
			const next = player.chooseToDiscard(get.prompt("xiaoguo", trigger.player));
			next.set("ai", function (card) {
				return _status.event.eff - get.useful(card);
			});
			next.set("logSkill", ["xiaoguo", trigger.player]);
			next.set(
				"eff",
				(function () {
					if (trigger.player.hasSkillTag("noe")) {
						return get.attitude(_status.event.player, trigger.player);
					}
					return get.damageEffect(trigger.player, player, _status.event.player);
				})()
			);
			const result = await next.forResult();
			if (result.bool) {
				if (get.mode() !== "identity" || player.identity !== "nei") {
					player.addExpose(0.15);
				}
				const result2 = await trigger.player
					.chooseToDiscard("he", "弃置一张装备牌并令" + get.translation(player) + "摸一张牌，或受到1点伤害", { type: "equip" })
					.set("ai", function (card) {
						if (_status.event.damage > 0) {
							return 0;
						}
						if (_status.event.noe) {
							return 12 - get.value(card);
						}
						return -_status.event.damage - get.value(card);
					})
					.set("damage", get.damageEffect(trigger.player, player, trigger.player))
					.set("noe", trigger.player.hasSkillTag("noe"))
					.forResult();
				if (result2.bool) {
					await player.draw();
				} else {
					await trigger.player.damage();
				}
			} else {
				event.finish();
			}
		},
	},
	suishi: {
		audio: 2,
		trigger: { global: "dying" },
		forced: true,
		popup: false,
		logAudio(event, player, name) {
			if (name == "dying") {
				return "suishi1.mp3";
			}
			return "suishi2.mp3";
		},
		filter(event, player) {
			return event.player != player && event.parent.name == "damage" && event.parent.source && event.parent.source != event.player;
		},
		async content(event, trigger, player) {
			let str;
			if (trigger.parent.source == player) {
				str = "随势：是否摸一张牌？";
			} else {
				str = "随势：是否令" + get.translation(player) + "摸一张牌？";
			}
			const result = await trigger.parent.source
				.chooseBool(str)
				.set("ai", function () {
					return get.attitude(_status.event.player, _status.event.target) > 0;
				})
				.set("target", player)
				.forResult();
			if (result.bool) {
				player.logSkill("suishi");
				trigger.parent.source.line(player, "green");
				await player.draw();
			}
		},
		ai: {
			halfneg: true,
		},
		group: "suishi2",
	},
	suishi2: {
		trigger: { global: "dieAfter" },
		forced: true,
		popup: false,
		sourceSkill: "suishi",
		filter(event, player) {
			return event.player != player && event.source && event.source != player && event.source != event.player;
		},
		async content(event, trigger, player) {
			let str;
			if (trigger.source == player) {
				str = "随势：是否失去1点体力？";
			} else {
				str = "随势：是否令" + get.translation(player) + "失去1点体力？";
			}
			const result = await trigger.source
				.chooseBool(str)
				.set("ai", function () {
					return get.attitude(_status.event.player, _status.event.target) < 0;
				})
				.set("target", player)
				.forResult();
			if (result.bool) {
				player.logSkill("suishi");
				trigger.source.line(player, "green");
				await player.loseHp();
			}
		},
	},
	sijian: {
		trigger: {
			player: "loseAfter",
			global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
		},
		direct: true,
		audio: 2,
		preHidden: true,
		filter(event, player) {
			if (player.countCards("h")) {
				return false;
			}
			if (event.name == "gain" && event.player == player) {
				return false;
			}
			var evt = event.getl(player);
			return evt && evt.hs && evt.hs.length > 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("sijian"), "弃置一名其他角色的一张牌", function (card, player, target) {
					return player != target && target.countCards("he") > 0;
				})
				.set("ai", function (target) {
					return -get.attitude(_status.event.player, target);
				})
				.setHiddenSkill(event.name)
				.forResult();
			if (result.bool) {
				player.logSkill("sijian", result.targets);
				event.target = result.targets[0];
				await player.discardPlayerCard(event.target, true);
			} else {
				event.finish();
			}
		},
		ai: {
			expose: 0.2,
		},
	},
	quji: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		position: "he",
		filterCard: true,
		selectCard() {
			var player = _status.event.player;
			return player.getDamagedHp();
		},
		filterTarget(card, player, target) {
			return target.hp < target.maxHp;
		},
		filter(event, player) {
			return player.hp < player.maxHp;
		},
		selectTarget() {
			return [1, ui.selected.cards.length];
		},
		complexSelect: true,
		check(card) {
			if (get.color(card) == "black") {
				return -1;
			}
			return 9 - get.value(card);
		},
		async content(event, trigger, player) {
			const { target, targets, cards } = event;
			await target.recover();
			if (target == targets[targets.length - 1]) {
				for (let i = 0; i < cards.length; i++) {
					if (get.color(cards[i], player) == "black") {
						await player.loseHp();
						break;
					}
				}
			}
		},
		ai: {
			result: {
				target: 1,
			},
			order: 6,
		},
	},
	junbing: {
		audio: 2,
		trigger: { global: "phaseJieshuBegin" },
		filter(event, player) {
			return event.player.countCards("h") <= 1 && (player == event.player || player.hasSkill("junbing"));
		},
		async cost(event, trigger, player) {
			event.result = await trigger.player
				.chooseBool(player == trigger.player ? get.prompt(event.skill) : "是否响应" + get.translation(player) + "的【郡兵】？", "摸一张牌" + (player == trigger.player ? "" : "，将所有手牌交给" + get.translation(player) + "，然后其交给你等量张牌"))
				.set("ai", () => get.event().choice)
				.set(
					"choice",
					(function () {
						let num = player.countCards("h"),
							att = get.attitude(trigger.player, player);
						if (num == 0) {
							return true;
						}
						if (num == 1) {
							return att > -1;
						}
						if (num == 2) {
							return att > 0;
						}
						return att > 1;
					})()
				)
				.forResult();
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			if (target != player) {
				game.log(target, "响应了", player, "的", "#g【郡兵】");
			}
			await target.draw();
			let cards = target.getCards("h");
			if (target == player || !cards.length) {
				return;
			}
			await target.give(cards, player);
			let num = cards.length,
				result;
			if (player.countCards("he") > num) {
				result = await player
					.chooseCard("郡兵：请还给" + get.translation(target) + get.translation(num) + "张牌", "he", true, num)
					.set("ai", card => {
						let player = _status.event.player,
							target = get.event().target;
						if (get.attitude(player, target) <= 0) {
							if (card.name == "du") {
								return 30;
							}
							return -get.value(card);
						}
						return 6 - get.value(card);
					})
					.set("target", target)
					.forResult();
			} else {
				result = {
					bool: player.hasCard(i => true, "he"),
					cards: player.getCards("he"),
				};
			}
			if (result.bool) {
				await player.give(result.cards, target);
			}
		},
	},
	xiongyi: {
		skillAnimation: true,
		animationColor: "gray",
		enable: "phaseUse",
		audio: 2,
		limited: true,
		filterTarget(card, player, target) {
			if (get.mode() == "guozhan") {
				if (player == target) {
					return true;
				}
				if (player.identity == "unknown") {
					if (!player.wontYe("qun")) {
						return false;
					}
					return target.identity == "qun";
				}
				return target.isFriendOf(player);
			} else {
				return true;
			}
		},
		multitarget: true,
		multiline: true,
		selectTarget() {
			if (get.mode() == "guozhan") {
				return -1;
			}
			return [1, Infinity];
		},
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			await game.asyncDraw(event.targets, 3);
			if (player.isDamaged()) {
				if (get.mode() == "guozhan") {
					if (player.isMinor(true)) {
						await player.recover();
					}
				} else if (player.isMinHp()) {
					await player.recover();
				}
			}
		},
		ai: {
			order: 1,
			result: {
				target(player) {
					var num = player.countCards("h");
					if (player.hp == 1) {
						return 1;
					}
					if (player.hp == 2 && num <= 2) {
						return 1;
					}
					if (player.hp == 3 && num <= 1) {
						return 1;
					}
					if (game.phaseNumber < game.players.length * 2) {
						return 0;
					}
					if (player.hasUnknown()) {
						return 0;
					}
					return 1;
				},
			},
		},
	},
	gzshushen: {
		audio: "shushen",
		trigger: { player: "recoverAfter" },
		direct: true,
		filter(event, player) {
			return game.hasPlayer(function (current) {
				return player != current && player.sameIdentityAs(current);
			});
		},
		async content(event, trigger, player) {
			event.num = trigger.num || 1;
			while (true) {
				const result = await player
					.chooseTarget(get.prompt2("gzshushen"), function (card, player, target) {
						return target != player && player.sameIdentityAs(target);
					})
					.set("ai", function (target) {
						return get.attitude(_status.event.player, target);
					})
					.forResult();
				if (result.bool) {
					player.logSkill("gzshushen", result.targets);
					await result.targets[0].draw();
					if (event.num > 1) {
						event.num--;
						continue;
					}
				}
				break;
			}
		},
		ai: {
			threaten: 0.8,
			expose: 0.1,
		},
	},
	shushen: {
		audio: 2,
		trigger: { player: "recoverAfter" },
		filter(event, player) {
			return game.hasPlayer(current => current != player) && event.num > 0;
		},
		getIndex: event => event.num,
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), lib.filter.notMe)
				.set("ai", target => {
					const player = get.player();
					return get.attitude(player, target);
				})
				.forResult();
		},
		async content(event, trigger, player) {
			await event.targets[0].chooseDrawRecover(2, true);
		},
		ai: {
			threaten: 0.8,
			expose: 0.1,
		},
	},
	shenzhi: {
		audio: 2,
		trigger: { player: "phaseZhunbeiBegin" },
		check(event, player) {
			if (player.hp > 2) {
				return false;
			}
			var cards = player.getCards("h");
			if (cards.length < player.hp) {
				return false;
			}
			if (cards.length > 3) {
				return false;
			}
			for (var i = 0; i < cards.length; i++) {
				if (get.value(cards[i]) > 7 || get.tag(cards[i], "recover") >= 1) {
					return false;
				}
			}
			return true;
		},
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		preHidden: true,
		async content(event, trigger, player) {
			const cards = player.getCards("h");
			event.bool = cards.length >= player.hp;
			await player.discard(cards);
			if (event.bool) {
				await player.recover();
			}
		},
	},
	
	xueji_old: {
		audio: "xueji",
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.hp < player.maxHp && player.countCards("he", { color: "red" }) > 0;
		},
		filterTarget(card, player, target) {
			return player != target && get.distance(player, target, "attack") <= 1;
		},
		selectTarget() {
			return [1, _status.event.player.maxHp - _status.event.player.hp];
		},
		position: "he",
		filterCard(card) {
			return get.color(card) == "red";
		},
		check(card) {
			return 8 - get.useful(card);
		},
		async content(event, trigger, player) {
			const { target } = event;
			await target.damage();
			await target.draw();
		},
		ai: {
			order: 7,
			result: {
				target(player, target) {
					return get.damageEffect(target, player);
				},
			},
			threaten(player, target) {
				if (target.hp == 1) {
					return 2;
				}
				if (target.hp == 2) {
					return 1.5;
				}
				return 0.5;
			},
			maixie: true,
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage")) {
						if (target.hp == target.maxHp && target.hasFriend()) {
							return [0, 1];
						}
					}
					if (get.tag(card, "recover") && player.hp >= player.maxHp - 1) {
						return [0, 0];
					}
				},
			},
		},
	},
	//FW关银屏
	oldhuxiao: {
		audio: "huxiao",
		trigger: { player: "shaMiss" },
		forced: true,
		async content(event, trigger, player) {
			if (player.stat[player.stat.length - 1].card.sha > 0) {
				player.stat[player.stat.length - 1].card.sha--;
			}
		},
	},
	oldwuji: {
		audio: "wuji",
		trigger: { player: "phaseJieshuBegin" },
		filter(event, player) {
			return player.getStat("damage") >= 3;
		},
		forced: true,
		juexingji: true,
		skillAnimation: true,
		animationColor: "orange",
		async content(event, trigger, player) {
			player.removeSkills("oldhuxiao");
			await player.gainMaxHp();
			await player.recover();
			player.awakenSkill(event.name);
		},
	},
	
	
	huxiao3: {
		onremove: true,
		mark: true,
		intro: {
			content: "players",
		},
		mod: {
			cardUsableTarget(card, player, target) {
				if (player.storage.huxiao3 && player.storage.huxiao3.includes(target)) {
					return true;
				}
			},
		},
	},
	//诸葛恪
	aocai: {
		audio: 2,
		audioname: ["gz_zhugeke"],
		enable: ["chooseToUse", "chooseToRespond"],
		hiddenCard(player, name) {
			if (player != _status.currentPhase && get.type(name) == "basic" && lib.inpile.includes(name)) {
				return true;
			}
		},
		filter(event, player) {
			if (event.responded || player == _status.currentPhase || event.aocai) {
				return false;
			}
			return lib.inpile.some(i => get.type(i) == "basic" && event.filterCard(get.autoViewAs({ name: i }, "unsure"), player, event));
		},
		delay: false,
		async content(event, trigger, player) {
			const evt = event.getParent(2);
			const cards = get.cards(get.mode() != "guozhan" && player.countCards("h") == 0 ? 4 : 2, true);
			const cardsx = cards.slice().map(card => {
				const cardx = ui.create.card();
				cardx.init(get.cardInfo(card));
				cardx._cardid = card.cardid;
				return cardx;
			});
			evt.set("aocai", true);
			player.directgains(cardsx, null, "aocai_hs");
			const result = await player
				.chooseCard(
					"傲才：选择要" + (evt.name == "chooseToUse" ? "使用" : "打出") + "的牌",
					(card, player) => {
						return get.event().cards.includes(card);
					},
					"s"
				)
				.set(
					"cards",
					cardsx.filter(card => {
						if (player.hasSkill("aozhan") && card.name == "tao") {
							return (
								evt.filterCard(
									{
										name: "sha",
										isCard: true,
										cards: [card],
									},
									evt.player,
									evt
								) ||
								evt.filterCard(
									{
										name: "shan",
										isCard: true,
										cards: [card],
									},
									evt.player,
									evt
								)
							);
						}
						return evt.filterCard(card, evt.player, evt);
					})
				)
				.set("ai", card => {
					if (get.type(card) == "equip") {
						return 0;
					}
					const evt = get.event().getParent(3),
						player = get.event().player;
					if (evt.type == "phase" && !player.hasValueTarget(card, null, true)) {
						return 0;
					}
					if (evt && evt.ai) {
						const tmp = _status.event;
						_status.event = evt;
						const result = (evt.ai || event.ai1)(card, player, evt);
						_status.event = tmp;
						return result;
					}
					return 1;
				})
				.forResult();
			let card;
			if (result.bool) {
				card = cards.find(card => card.cardid === result.cards[0]._cardid);
			}
			const cards2 = player.getCards("s", card => card.hasGaintag("aocai_hs"));
			if (player.isOnline2()) {
				player.send(
					(cards, player) => {
						cards.forEach(i => i.delete());
						if (player == game.me) {
							ui.updatehl();
						}
					},
					cards2,
					player
				);
			}
			cards2.forEach(i => i.delete());
			if (player == game.me) {
				ui.updatehl();
			}
			if (card) {
				let name = card.name,
					aozhan = player.hasSkill("aozhan") && name == "tao";
				if (aozhan) {
					name = evt.filterCard(
						{
							name: "sha",
							isCard: true,
							cards: [card],
						},
						evt.player,
						evt
					)
						? "sha"
						: "shan";
				}
				if (evt.name == "chooseToUse") {
					game.broadcastAll(
						(result, name) => {
							lib.skill.aocai_backup.viewAs = { name: name, cards: [result], isCard: true };
						},
						card,
						name
					);
					evt.set("_backupevent", "aocai_backup");
					evt.set("openskilldialog", "请选择" + get.translation(card) + "的目标");
					evt.backup("aocai_backup");
				} else {
					delete evt.result.used;
					delete evt.result.skill;
					evt.result.card = get.autoViewAs(card);
					if (aozhan) {
						evt.result.card.name = name;
					}
					evt.result.cards = [card];
					evt.redo();
					return;
				}
			}
			evt.goto(0);
		},
		ai: {
			effect: {
				target(card, player, target, effect) {
					if (get.tag(card, "respondShan")) {
						return 0.7;
					}
					if (get.tag(card, "respondSha")) {
						return 0.7;
					}
				},
			},
			order: 11,
			respondShan: true,
			respondSha: true,
			result: {
				player(player) {
					if (_status.event.dying) {
						return get.attitude(player, _status.event.dying);
					}
					return 1;
				},
			},
		},
		subSkill: {
			backup: {
				async precontent(event, trigger, player) {
					var name = event.result.card.name,
						cards = event.result.card.cards.slice(0);
					event.result.cards = cards;
					var rcard = cards[0],
						card;
					if (rcard.name == name) {
						card = get.autoViewAs(rcard);
					} else {
						card = get.autoViewAs({ name, isCard: true });
					}
					event.result.card = card;
					event.result._apply_args = { addSkillCount: false };
				},
				filterCard: () => false,
				selectCard: -1,
				log: false,
			},
		},
	},
	hongyuan: {
		trigger: { player: "phaseDrawBegin2" },
		direct: true,
		audio: 2,
		filter(event, player) {
			return !event.numFixed && event.num > 0;
		},
		async content(event, trigger, player) {
			let check;
			if (player.countCards("h") == 0) {
				check = false;
			} else {
				check =
					game.countPlayer(function (current) {
						return player != current && get.attitude(player, current) > 1;
					}) >= 2;
			}
			let result;
			if (get.is.versus()) {
				event.versus = true;
				const next = player.chooseBool(get.prompt2("hongyuan"));
				next.ai = function () {
					return (
						game.countPlayer(function (current) {
							return player.side == current.side;
						}) > 2
					);
				};
				result = await next.forResult();
			} else {
				result = await player
					.chooseTarget(
						get.prompt2("hongyuan"),
						[1, 2],
						function (card, player, target) {
							return player != target;
						},
						function (target) {
							if (!_status.event.check) {
								return 0;
							}
							return get.attitude(_status.event.player, target);
						}
					)
					.set("check", check)
					.forResult();
			}
			if (result.bool) {
				let targets;
				if (event.versus) {
					targets = game.filterPlayer(function (current) {
						return current != player && current.side == player.side;
					});
				} else {
					targets = result.targets;
				}
				player.logSkill("hongyuan", targets);
				const drawNext = game.asyncDraw(targets);
				trigger.num--;
				await drawNext;
			}
		},
	},
	huanshi: {
		audio: 2,
		trigger: { global: "judge" },
		filter(event, player) {
			return player.countCards("he") > 0;
		},
		logTarget: "player",
		check(event, player) {
			if (get.attitude(player, event.player) <= 0) {
				return false;
			}
			var cards = player.getCards("he");
			var judge = event.judge(event.player.judging[0]);
			for (var i = 0; i < cards.length; i++) {
				var judge2 = event.judge(cards[i]);
				if (judge2 > judge) {
					return true;
				}
				if (_status.currentPhase != player && judge2 == judge && get.color(cards[i]) == "red" && get.useful(cards[i]) < 5) {
					return true;
				}
			}
			return false;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			const judge = trigger.judge(target.judging[0]);
			const attitude = get.attitude(target, player);
			const result = await target
				.choosePlayerCard("请选择代替判定的牌", "he", "visible", true, player)
				.set("ai", function (button) {
					var card = button.link;
					var judge = _status.event.judge;
					var attitude = _status.event.attitude;
					var result = trigger.judge(card) - judge;
					var player = _status.event.player;
					if (result > 0) {
						return 20 + result;
					}
					if (result == 0) {
						if (_status.currentPhase == player) {
							return 0;
						}
						if (attitude >= 0) {
							return get.color(card) == "red" ? 7 : 0 - get.value(card);
						} else {
							return get.color(card) == "black" ? 10 : 0 + get.value(card);
						}
					}
					if (attitude >= 0) {
						return get.color(card) == "red" ? 0 : -10 + result;
					} else {
						return get.color(card) == "black" ? 0 : -10 + result;
					}
				})
				.set("filterButton", function (button) {
					var player = _status.event.target;
					var card = button.link;
					var mod2 = game.checkMod(card, player, "unchanged", "cardEnabled2", player);
					if (mod2 != "unchanged") {
						return mod2;
					}
					var mod = game.checkMod(card, player, "unchanged", "cardRespondable", player);
					if (mod != "unchanged") {
						return mod;
					}
					return true;
				})
				.set("judge", judge)
				.set("attitude", attitude)
				.forResult();
			if (result.bool) {
				event.card = result.links[0];
				const respondNext = player.respond(event.card, "highlight", "noOrdering");
				respondNext.nopopup = true;
				await respondNext;
				if (trigger.player.judging[0].clone) {
					trigger.player.judging[0].clone.classList.remove("thrownhighlight");
					game.broadcast(function (card) {
						if (card.clone) {
							card.clone.classList.remove("thrownhighlight");
						}
					}, trigger.player.judging[0]);
					game.addVideo("deletenode", player, get.cardsInfo([trigger.player.judging[0].clone]));
				}
				game.cardsDiscard(trigger.player.judging[0]);
				trigger.player.judging[0] = event.card;
				trigger.orderingCards.add(event.card);
				game.log(trigger.player, "的判定牌改为", event.card);
				await game.delay(2);
			} else {
				event.finish();
			}
		},
		ai: {
			rejudge: true,
			tag: {
				rejudge: 1,
			},
		},
	},
	mingzhe: {
		audio: 2,
		audioname2: { wangyuanji: "qc_mingzhe" },
		trigger: {
			player: ["useCard", "respond", "loseAfter"],
			global: "loseAsyncAfter",
		},
		frequent: true,
		getIndex(event, player) {
			if (event.name.indexOf("lose") != 0) {
				return 1;
			}
			return event.getl?.(player)?.cards2?.filter(card => get.color(card, player) == "red").length;
		},
		filter(event, player) {
			if (player == _status.currentPhase) {
				return false;
			}
			if (event.name.indexOf("lose") != 0) {
				return get.color(event.card) == "red";
			}
			return event.type == "discard";
		},
		async content(event, trigger, player) {
			await player.draw();
		},
		ai: { threaten: 0.7 },
	},

	duwu: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(function (current) {
				return current.hp > 0 && current.hp <= player.countCards("he") && player.inRange(current);
			});
		},
		filterCard() {
			if (ui.selected.targets.length) {
				return false;
			}
			return true;
		},
		position: "he",
		selectCard: [1, Infinity],
		complexSelect: true,
		complexCard: true,
		filterTarget(card, player, target) {
			return target != player && target.hp > 0 && player.inRange(target) && ui.selected.cards.length == target.hp;
		},
		check(card) {
			var player = _status.event.player;
			if (
				game.hasPlayer(function (current) {
					return current != player && current.hp > 0 && player.inRange(current) && ui.selected.cards.length == current.hp && get.damageEffect(current, player, player) > 0;
				})
			) {
				return 0;
			}
			switch (ui.selected.cards.length) {
				case 0:
					return 8 - get.value(card);
				case 1:
					return 6 - get.value(card);
				case 2:
					return 3 - get.value(card);
				default:
					return 0;
			}
		},
		async content(event, trigger, player) {
			const { target } = event;
			player.addTempSkill("duwu2");
			target.damage({ nocard: true });
		},
		ai: {
			damage: true,
			order: 2,
			result: {
				target(player, target) {
					return get.damageEffect(target, player);
				},
			},
			threaten: 1.5,
			expose: 0.3,
		},
	},
	duwu2: {
		trigger: { global: "dyingAfter" },
		forced: true,
		popup: false,
		charlotte: true,
		sourceSkill: "duwu",
		filter(event, player) {
			if (!event.player.isIn() || !event.reason) {
				return false;
			}
			let evt = event.reason.getParent();
			return evt.name == "duwu" && evt.player == player;
		},
		async content(event, trigger, player) {
			player.loseHp();
			player.tempBanSkill("duwu");
		},
	},
	yicong: {
		trigger: {
			player: ["changeHp"],
		},
		audio: 2,
		audioname: ["re_gongsunzan"],
		forced: true,
		filter(event, player) {
			return get.sgn(player.hp - 2.5) != get.sgn(player.hp - 2.5 - event.num);
		},
		async content(event, trigger, player) {},
		mod: {
			globalFrom(from, to, current) {
				if (from.hp > 2) {
					return current - 1;
				}
			},
			globalTo(from, to, current) {
				if (to.hp <= 2) {
					return current + 1;
				}
			},
		},
		ai: {
			threaten: 0.8,
		},
	},
	yongsi: {
		audio: 2,
		group: ["yongsi1", "yongsi2"],
		locked: true,
		ai: {
			threaten: 3.2,
		},
	},
	yongsi1: {
		audio: true,
		trigger: { player: "phaseDrawBegin2" },
		forced: true,
		sourceSkill: "yongsi",
		filter(event, player) {
			return !event.numFixed;
		},
		async content(event, trigger, player) {
			trigger.num += game.countGroup();
		},
	},
	yongsi2: {
		audio: true,
		trigger: { player: "phaseDiscardBegin" },
		forced: true,
		sourceSkill: "yongsi",
		async content(event, trigger, player) {
			player.chooseToDiscard({ selectCard: game.countGroup(), position: "he", forced: true });
		},
	},
	bifa: {
		trigger: { player: "phaseJieshuBegin" },
		direct: true,
		audio: 2,
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseCardTarget({
					filterCard: true,
					filterTarget(card, player, target) {
						return player != target && !target.getExpansions("bifa2").length;
					},
					ai1(card) {
						return 7 - get.value(card);
					},
					ai2(target) {
						var num = target.hasSkillTag("maixie") ? 2 : 0;
						return -get.attitude(_status.event.player, target) - num;
					},
					prompt: get.prompt2("bifa"),
				})
				.forResult();
			if (result.bool) {
				event.forceDie = true;
				const target = result.targets[0];
				event.target = target;
				player.logSkill("bifa", result.targets[0]);
				event.card = result.cards[0];
				target.storage.bifa2 = [result.cards[0], player];
				if (!_status.connectMode && player.isUnderControl(true)) {
					player.$giveAuto(result.cards[0], target, false);
				} else {
					player.$give(1, target, false);
				}
				const expandNext = target.addToExpansion(result.cards[0]);
				expandNext.gaintag.add("bifa2");
				await expandNext;
				if (target.getExpansions("bifa2").includes(event.card)) {
					target.addSkill("bifa2");
				} else {
					delete target.storage.bifa2;
				}
			} else {
				event.finish();
			}
		},
		ai: {
			threaten: 1.7,
			expose: 0.3,
		},
	},
	bifa2: {
		trigger: { player: "phaseZhunbeiBegin" },
		forced: true,
		charlotte: true,
		audio: false,
		sourceSkill: "bifa",
		filter(event, player) {
			return player.storage.bifa2 && player.getExpansions("bifa2").includes(player.storage.bifa2[0]);
		},
		async content(event, trigger, player) {
			let result;
			if (player.storage.bifa2[1].isIn() && player.countCards("h")) {
				result = await player
					.chooseCard(get.translation(player.storage.bifa2[1]) + "的笔伐牌为：", function (card) {
						return get.type(card, "trick") == _status.event.type;
					})
					.set("ai", function (card) {
						return 8 - get.value(card);
					})
					.set("type", get.type(player.storage.bifa2[0], "trick"))
					.set("promptx", [[player.storage.bifa2[0]], "请交给其一张与此牌类别相同的手牌，否则失去1点体力"])
					.forResult();
			} else {
				event.directfalse = true;
				result = event._result;
			}
			if (result.bool && !event.directfalse) {
				const giveNext = player.give(result.cards, player.storage.bifa2[1]);
				const gainNext = player.gain(player.storage.bifa2[0], "draw");
				await giveNext;
				await gainNext;
			} else {
				await player.loseHp();
			}
			player.removeSkill("bifa2");
		},
		marktext: "檄",
		intro: {
			markcount: () => 1,
			name: "笔伐",
			content: "已成为〖笔伐〗的目标",
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
			delete player.storage[skill];
		},
	},
	songci: {
		onChooseToUse(event) {
			event.targetprompt2.add(target => {
				if (event.skill !== "songci" || !target.classList.contains("selectable")) {
					return;
				}
				if (target.countCards("h") > target.hp) {
					return "弃牌";
				} else {
					return "摸牌";
				}
			});
		},
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return game.hasPlayer(current => get.info("songci").filterTarget(null, player, current));
		},
		filterTarget(card, player, target) {
			return !player.getStorage("songci").includes(target);
		},
		logAudio(event, player) {
			const target = event.targets[0],
				goon = target.countCards("h") > target.hp;
			return goon ? "songci2.mp3" : "songci1.mp3";
		},
		async content(event, trigger, player) {
			const { target } = event,
				goon = target.countCards("h") > target.hp;
			player.markAuto(event.name, [target]);
			if (goon) {
				await target.chooseToDiscard(2, "he", true);
			} else {
				await target.draw(2);
			}
		},
		intro: { content: "已对$发动过〖颂词〗" },
		ai: {
			order: 7,
			threaten: 1.6,
			expose: 0.2,
			result: {
				target(player, target) {
					if (target.countCards("h") <= target.hp) {
						return 1;
					} else if (target.countCards("h") > target.hp) {
						return -1;
					}
				},
			},
		},
		group: "songci_draw",
		subSkill: {
			draw: {
				audio: "songci",
				trigger: { player: "phaseDiscardEnd" },
				forced: true,
				filter(event, player) {
					return !game.hasPlayer(current => {
						return !player.getStorage("songci").includes(current);
					});
				},
				async content(event, trigger, player) {
					await player.draw();
				},
			},
		},
	},
	baobian: {
		trigger: { player: ["phaseBefore", "changeHp"] },
		forced: true,
		popup: false,
		init(player) {
			if (game.online) {
				return;
			}
			player.removeAdditionalSkill("baobian");
			var list = [];
			if (player.hp <= 3) {
				//if(trigger.num!=undefined&&trigger.num<0&&player.hp-trigger.num>1) player.logSkill('baobian');
				list.push("oltiaoxin");
			}
			if (player.hp <= 2) {
				list.push("olpaoxiao");
			}
			if (player.hp <= 1) {
				list.push("xinshensu");
			}
			if (list.length) {
				player.addAdditionalSkill("baobian", list);
			}
		},
		derivation: ["oltiaoxin", "olpaoxiao", "xinshensu"],
		async content(event, trigger, player) {
			player.removeAdditionalSkill("baobian");
			const list = [];
			if (player.hp <= 3) {
				if (trigger.num != null && trigger.num < 0 && player.hp - trigger.num > 1) {
					player.logSkill("baobian");
				}
				list.push("oltiaoxin");
			}
			if (player.hp <= 2) {
				list.push("olpaoxiao");
			}
			if (player.hp <= 1) {
				list.push("xinshensu");
			}
			if (list.length) {
				player.addAdditionalSkill("baobian", list);
			}
		},
		ai: {
			maixie: true,
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage")) {
						if (!target.hasFriend()) {
							return;
						}
						if (target.hp >= 4) {
							return [0, 1];
						}
					}
					if (get.tag(card, "recover") && player.hp >= player.maxHp - 1) {
						return [0, 0];
					}
				},
			},
		},
	},
	chongzhen: {
		audio: 2,
		audioname: ["huan_zhaoyun"],
		trigger: { player: ["useCard", "respond"] },
		filter(event, player) {
			if (event.card.name != "sha" && event.card.name != "shan") {
				return false;
			}
			if (!event.skill || event.skill.indexOf("fanghun") + event.skill.indexOf("longdan") == -2) {
				return false;
			}
			const target = lib.skill.chongzhen.logTarget(event, player);
			return target && target.isIn();
		},
		logTarget(event, player) {
			if (event.name == "respond") {
				return event.source;
			}
			if (event.card.name == "sha") {
				return event.targets[0];
			}
			return event.respondTo[0];
		},
		async cost(event, trigger, player) {
			const target = lib.skill.chongzhen.logTarget(trigger, player);
			const canGain = target.countGainableCards(player, "h") > 0;
			const controls = [];
			if (canGain) {
				controls.push("获得其一张手牌");
			}
			controls.push("对其造成1点伤害");
			controls.push("cancel2");
			let choice = controls.indexOf("对其造成1点伤害");
			if (get.attitude(player, target) > 0) {
				choice = controls.indexOf("cancel2");
			} else if (canGain && target.hp > 1) {
				choice = controls.indexOf("获得其一张手牌");
			}
			const result = await player
				.chooseControl({
					controls,
					prompt: get.prompt2(event.skill, target, player),
				})
				.set("choice", choice)
				.forResult();
			if (typeof result?.control == "string" && result.control != "cancel2") {
				event.result = {
					bool: true,
					cost_data: result.control,
				};
			}
		},
		async content(event, trigger, player) {
			const target = lib.skill.chongzhen.logTarget(trigger, player);
			let draw = false;
			if (event.cost_data == "获得其一张手牌") {
				const count = target.countCards("h");
				const gain = await player.gainPlayerCard({ target, position: "h", forced: true }).forResult();
				if (count == 1 && gain.cards?.length) {
					draw = true;
				}
			} else {
				const damage = target.damage({ num: 1, source: player, nocard: true });
				await damage;
				if (damage._dyinged) {
					draw = true;
				}
			}
			if (draw) {
				await player.draw(2);
			}
		},
		ai: {
			combo: "ollongdan",
			mingzhi: false,
			effect: {
				target(card, player, target, current) {
					if (get.tag(card, "respondShan") || get.tag(card, "respondSha")) {
						if (get.attitude(target, player) <= 0) {
							if (current > 0) {
								return;
							}
							if (target.countCards("h") == 0) {
								return 1.6;
							}
							if (target.countCards("h") == 1) {
								return 1.2;
							}
							if (target.countCards("h") == 2) {
								return [0.8, 0.2, 0, -0.2];
							}
							return [0.4, 0.7, 0, -0.7];
						}
					}
				},
			},
		},
	},
	lihun: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filterTarget(card, player, target) {
			return player != target && target.hasSex("male");
		},
		filterCard: true,
		position: "he",
		logAudio: () => 1,
		async content(event, trigger, player) {
			const { target } = event;
			await player.gainPlayerCard(target, true, "h", target.countCards("h"));
			await player.turnOver();
			player.addSkill("lihun2");
			player.markAuto("lihun2", target);
		},
		check(card) {
			return 8 - get.value(card);
		},
		ai: {
			order: 10,
			result: {
				player(player) {
					if (player.classList.contains("turnedover")) {
						return 10;
					}
					return 0;
				},
				target(player, target) {
					if (target.countCards("h") > target.hp) {
						return target.hp - target.countCards("h");
					}
					return 0;
				},
			},
			threaten: 1.5,
		},
	},
	lihun2: {
		trigger: { player: "phaseUseEnd" },
		forced: true,
		audio: "lihun2.mp3",
		sourceSkill: "lihun",
		onremove: true,
		async content(event, trigger, player) {
			player.storage.lihun2 = player.storage.lihun2.sortBySeat();
			for (let i of player.storage.lihun2) {
				if (!i.isIn() || i.hp <= 0) {
					continue;
				}
				if (!player.countCards("he")) {
					break;
				}
				let cards = player.getCards("he");
				if (cards.length > i.hp) {
					const next = await player.chooseCard("he", true, i.hp, "离魂：选择要交给" + get.translation(i) + "的牌").forResult();
					cards = next.cards;
				}
				await player.give(cards, i);
			}
			player.removeSkill("lihun2");
		},
	},
	
	tianming: {
		audio: 2,
		audioname2: { caoteng: "tianming_caoteng" },
		trigger: { target: "useCardToTargeted" },
		check(event, player) {
			var cards = player.getCards("h");
			if (cards.length <= 2) {
				for (var i = 0; i < cards.length; i++) {
					if (cards[i].name == "shan" || cards[i].name == "tao") {
						return false;
					}
				}
			}
			return true;
		},
		filter(event, player) {
			return event.card.name == "sha";
		},
		async content(event, trigger, player) {
			await player.chooseToDiscard(2, true, "he");
			await player.draw(2);
			const players = game.filterPlayer();
			players.sort(function (a, b) {
				return b.hp - a.hp;
			});
			if (players[0].hp > players[1].hp && players[0] != player) {
				const boolNext = players[0].chooseBool(get.prompt2("tianming"));
				const result = await boolNext.forResult();
				if (result.bool) {
					await players[0].chooseToDiscard(2, true, "he");
					await players[0].draw(2);
				}
			} else {
				event.finish();
			}
		},
		ai: {
			effect: {
				target_use(card, player, target, current) {
					if (card.name == "sha") {
						return [1, 0.5];
					}
				},
			},
		},
	},
	mizhao: {
		enable: "phaseUse",
		usable: 1,
		audio: 2,
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		filterCard: true,
		selectCard: -1,
		filterTarget(card, player, target) {
			return player != target;
		},
		discard: false,
		lose: false,
		delay: false,
		ai: {
			order: 1,
			result: {
				player: 0,
				target(player, target) {
					if (target.hasSkillTag("nogain")) {
						return 0;
					}
					if (player.countCards("h") > 1) {
						return 1;
					}
					var players = game.filterPlayer();
					for (var i = 0; i < players.length; i++) {
						if (players[i].countCards("h") && players[i] != target && players[i] != player && get.attitude(player, players[i]) < 0) {
							break;
						}
					}
					if (i == players.length) {
						return 1;
					}
					return -2 / (target.countCards("h") + 1);
				},
			},
		},
		async content(event, trigger, player) {
			const { targets, cards } = event;
			event.target1 = targets[0];
			await player.give(cards, targets[0], false);
			if (!targets[0].countCards("h")) {
				event.finish();
				return;
			}
			const players = game.filterPlayer();
			let i;
			for (i = 0; i < players.length; i++) {
				if (players[i] != event.target1 && players[i] != player && event.target1.canCompare(players[i])) {
					break;
				}
			}
			if (i == players.length) {
				event.finish();
				return;
			}
			const result = await player
				.chooseTarget(true, "选择拼点目标", function (card, player, target) {
					return _status.event.target1.canCompare(target) && target != player;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					var eff = get.effect(target, { name: "sha" }, _status.event.target1, player);
					var att = get.attitude(player, target);
					if (att > 0) {
						return eff - 10;
					}
					return eff;
				})
				.set("target1", event.target1)
				.set("forceDie", true)
				.forResult();
			if (result.targets.length) {
				event.target2 = result.targets[0];
				event.target1.line(event.target2);
				const compareResult = await event.target1.chooseToCompare(event.target2).forResult();
				if (!compareResult.tie) {
					if (compareResult.bool) {
						if (event.target1.canUse({ name: "sha", isCard: true }, event.target2, false)) {
							await event.target1.useCard({ name: "sha", isCard: true }, event.target2);
						}
					} else if (event.target2.canUse({ name: "sha", isCard: true }, event.target1, false)) {
						await event.target2.useCard({ name: "sha", isCard: true }, event.target1);
					}
				}
			} else {
				event.finish();
			}
		},
	},
	gongao: {
		audio: 2,
		trigger: { global: "dieAfter" },
		forced: true,
		async content(event, trigger, player) {
			player.gainMaxHp();
			player.recover();
		},
		ai: {
			threaten: 1.5,
		},
	},
	juyi: {
		skillAnimation: true,
		animationColor: "thunder",
		audio: 2,
		derivation: ["benghuai", "weizhong"],
		trigger: { player: "phaseZhunbeiBegin" },
		filter(event, player) {
			return player.maxHp > game.countPlayer();
		},
		forced: true,
		juexingji: true,
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			player.draw(player.maxHp);
			player.addSkills(["benghuai", "weizhong"]);
		},
	},
	benghuai_zhugedan: { audio: 1 },
	weizhong: {
		audio: 1,
		trigger: { player: ["gainMaxHpEnd", "loseMaxHpEnd"] },
		forced: true,
		async content(event, trigger, player) {
			player.draw(player.isMinHandcard() ? 2 : 1);
		},
	},
	kuangfu: {
		trigger: { source: "damageSource" },
		audio: 2,
		filter(event) {
			if (event._notrigger.includes(event.player)) {
				return false;
			}
			return event.card && event.card.name == "sha" && event.player.countCards("e");
		},
		logTarget: "player",
		preHidden: true,
		check(event, player) {
			return get.attitude(player, event.player) <= 0;
		},
		async content(event, trigger, player) {
			const neg = get.attitude(player, trigger.player) <= 0;
			const result = await player
				.choosePlayerCard("e", trigger.player)
				.set("ai", function (button) {
					if (_status.event.neg) {
						return get.buttonValue(button);
					}
					return 0;
				})
				.set("neg", neg)
				.forResult();
			if (result.bool) {
				event.card = result.links[0];
				let boolResult;
				if (player.canEquip(event.card)) {
					const boolNext = player.chooseBool("是否将" + get.translation(event.card) + "置入自己的装备区？");
					boolNext.ai = function () {
						return true;
					};
					boolResult = await boolNext.forResult();
				} else {
					event._result = { bool: false };
					boolResult = event._result;
				}
				if (boolResult.bool) {
					trigger.player.$give(event.card, player, false);
					player.equip(event.card);
				} else {
					await trigger.player.discard(event.card);
				}
			} else {
				event.finish();
			}
		},
	},
	xinfu_lingren: {
		audio: 2,
		trigger: { player: "useCardToPlayered" },
		usable: 1,
		filter(event, player) {
			if (!player.isPhaseUsing() || !event.isFirstTarget) {
				return false;
			}
			return event.card.name === "sha" && (get.type(event.card) === "trick" || get.tag(event.card, "damage"));
		},
		derivation: ["new_rejianxiong", "rexingshang"],
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt(event.name.slice(0, -5)), "选择一名目标角色并猜测其手牌构成", (card, player, target) => {
					return _status.event.targets.includes(target);
				})
				.set("ai", target => {
					return 2 - get.attitude(get.player(), target);
				})
				.set("targets", trigger.targets)
				.forResult();
		},
		async content(event, trigger, player) {
			const {
				targets: [target],
			} = event;
			const list = ["basic", "trick", "equip"].map(type => ["", "", "caoying_" + type]);
			const result = await player
				.chooseButton(["凌人：猜测其有哪些类别的手牌", [list, "vcard"]], [0, 3], true)
				.set("ai", button => {
					return get.event().choice.includes(button.link[2].slice(8));
				})
				.set(
					"choice",
					(() => {
						if (!target.countCards("h")) {
							return [];
						}
						let choice = [],
							known = target.getKnownCards(player),
							unknown = target.getCards("h", i => !known.includes(i));
						for (let i of known) {
							choice.add(get.type2(i, target));
						}
						if (!unknown.length || choice.length > 2) {
							return choice;
						}
						let rand = 0.05;
						if (!choice.includes("basic")) {
							if (unknown.some(i => get.type(i, null, target) === "basic")) {
								rand = 0.95;
							}
							if (Math.random() < rand) {
								choice.push("basic");
							}
						}
						if (!choice.includes("trick")) {
							if (unknown.some(i => get.type(i, "trick", target) === "trick")) {
								rand = 0.9;
							} else {
								rand = 0.1;
							}
							if (Math.random() < rand) {
								choice.push("trick");
							}
						}
						if (!choice.includes("equip")) {
							if (unknown.some(i => get.type(i, null, target) === "equip")) {
								rand = 0.75;
							} else {
								rand = 0.25;
							}
							if (Math.random() < rand) {
								choice.push("equip");
							}
						}
						return choice;
					})()
				)
				.forResult();
			if (!result?.bool) {
				return;
			}
			const choices = result.links.map(i => i[2].slice(8));
			if (!event.isMine() && !event.isOnline()) {
				await game.delayx();
			}
			let num = 0;
			["basic", "trick", "equip"].forEach(type => {
				if (choices.includes(type) == target.hasCard(card => get.type2(card, target) === type, "h")) {
					num++;
				}
			});
			player.popup("猜对" + get.cnNumber(num) + "项");
			game.log(player, "猜对了" + get.cnNumber(num) + "项");
			if (num > 0) {
				const map = trigger.customArgs;
				const id = target.playerid;
				map[id] ??= {};
				if (typeof map[id].extraDamage != "number") {
					map[id].extraDamage = 0;
				}
				map[id].extraDamage++;
			}
			if (num > 1) {
				await player.draw(2);
			}
			if (num > 2) {
				await player.addTempSkills(get.info(event.name).derivation, { player: "phaseBegin" });
			}
		},
		ai: { threaten: 2.4 },
	},
	lingren_jianxiong: { audio: 1 },
	lingren_xingshang: { audio: 1 },
	xinfu_fujian: {
		audio: 2,
		trigger: {
			player: "phaseJieshuBegin",
		},
		filter(event, player) {
			return !game.hasPlayer(function (current) {
				return current.countCards("h") == 0;
			});
		},
		forced: true,
		async content(event, trigger, player) {
			event.num = 0;
			const list = game.filterPlayer(target => {
				if (target.isMinHandcard()) {
					event.num = target.countCards("h");
				}
				return player !== target;
			});
			if (event.num < 1) {
				event.finish();
				return;
			}
			const target = list.randomGet();
			const cards = target.getCards("h").randomGets(event.num);
			player.line(target);
			const content = [`${get.translation(target)}的部分手牌`, cards];
			game.log(player, "观看了", target, "的部分手牌");
			player.chooseControl({ controls: ["ok"] }).set("dialog", content);
		},
	},
	olfujian: {
		audio: "xinfu_fujian",
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		filter(event, player) {
			return game.hasPlayer(target => target != player && target.countCards("h"));
		},
		forced: true,
		async content(event, trigger, player) {
			const bool =
				game
					.filterPlayer(current => current != player)
					.map(current => current.countCards("h"))
					.toUniqued().length == 1;
			const targets = game.filterPlayer(target => {
				if (target == player || !target.countCards("h")) {
					return false;
				}
				return bool || !target.isMaxHandcard(null, current => current != player);
			});
			if (!targets?.length) {
				return;
			}
			const target = targets.randomGet();
			player.line(target);
			game.log(player, "观看了", target, "的手牌");
			await player.viewHandcards(target);
		},
	},
	xinfu_xionghuo: {
		audio: 2,
		enable: "phaseUse",
		filter(event, player) {
			return player.countMark("xinfu_xionghuo") > 0;
		},
		filterTarget(card, player, target) {
			return player != target && !target.hasMark("xinfu_xionghuo");
		},
		async content(event, trigger, player) {
			const { target } = event;
			player.removeMark("xinfu_xionghuo", 1);
			target.addMark("xinfu_xionghuo", 1);
		},
		ai: {
			order: 11,
			result: {
				target(player, target) {
					if (
						(player.countMark("xinfu_xionghuo") >= 2 ||
							!game.hasPlayer(function (current) {
								return current != player && get.attitude(player, current) < 0 && current.hasMark("xinfu_xionghuo");
							})) &&
						player.countCards("h", function (card) {
							return (
								get.tag(card, "damage") &&
								player.canUse(card, target, null, true) &&
								player.getUseValue(card) > 0 &&
								get.effect_use(target, card, player) > 0 &&
								target.hasSkillTag("filterDamage", null, {
									player: player,
									card: card,
								})
							);
						})
					) {
						return 3 / Math.max(1, target.hp);
					}
					if (
						(!player.hasUnknown() &&
							game.countPlayer(function (current) {
								return get.attitude(player, current) < 0;
							}) <= 1) ||
						player.countMark("xinfu_xionghuo") >= 2
					) {
						return -1;
					}
					return 0;
				},
			},
			effect: {
				player(card, player, target) {
					if (
						player != target &&
						get.tag(card, "damage") &&
						target &&
						target.hasMark("xinfu_xionghuo") &&
						!target.hasSkillTag("filterDamage", null, {
							player: player,
							card: card,
						})
					) {
						return [1, 0, 1, -2];
					}
				},
			},
			threaten: 1.6,
		},
		marktext: "戾",
		intro: {
			name: "暴戾",
			content: "mark",
		},
		group: ["xinfu_xionghuo_init", "xinfu_xionghuo_damage", "xinfu_xionghuo_effect"],
		subSkill: {
			init: {
				audio: "xinfu_xionghuo",
				trigger: {
					global: "phaseBefore",
					player: "enterGame",
				},
				filter(event, player) {
					if (player.countMark("xinfu_xionghuo") >= 3) {
						return false;
					}
					return event.name != "phase" || game.phaseNumber == 0;
				},
				forced: true,
				locked: false,
				async content(event, trigger, player) {
					player.addMark("xinfu_xionghuo", 3 - player.countMark("xinfu_xionghuo"));
				},
			},
			damage: {
				audio: "xinfu_xionghuo",
				trigger: { source: "damageBegin1" },
				filter(event, player) {
					return event.player.countMark("xinfu_xionghuo") > 0 && event.player != player;
				},
				forced: true,
				locked: false,
				logTarget: "player",
				async content(event, trigger, player) {
					trigger.num++;
				},
			},
			effect: {
				audio: "xinfu_xionghuo",
				trigger: { global: "phaseUseBegin" },
				filter(event, player) {
					return event.player.countMark("xinfu_xionghuo") > 0 && event.player != player;
				},
				line: false,
				forced: true,
				locked: false,
				logTarget: "player",
				async content(event, trigger, player) {
					trigger.player.removeMark("xinfu_xionghuo", trigger.player.countMark("xinfu_xionghuo"));
					const num = get.rand(0, 2);
					switch (num) {
						case 0: {
							player.line(trigger.player, "fire");
							await trigger.player.damage("fire");
							trigger.player.addTempSkill("xinfu_xionghuo_disable");
							trigger.player.markAuto("xinfu_xionghuo_disable", [player]);
							break;
						}
						case 1: {
							player.line(trigger.player, "water");
							await trigger.player.loseHp();
							trigger.player.addMark("xinfu_xionghuo_low", 1, false);
							trigger.player.addTempSkill("xinfu_xionghuo_low");
							break;
						}
						case 2: {
							player.line(trigger.player, "green");
							/*
							var card1=trigger.player.getCards('h').randomGet();
							var card2=trigger.player.getCards('e').randomGet();
							var list=[];
							if(card1) list.push(card1);
							if(card2) list.push(card2);
							if(list.length) player.gain(list,trigger.player,'giveAuto','bySelf');
							*/
							const cards = trigger.player.getGainableCards(player, "he");
							if (cards.length) {
								await player.gain(cards.randomGets(2), trigger.player, "giveAuto", "bySelf");
							}
							break;
						}
					}
					await game.delay();
				},
			},
			disable: {
				mod: {
					playerEnabled(card, player, target) {
						if (card.name == "sha" && player.getStorage("xinfu_xionghuo_disable").includes(target)) {
							return false;
						}
					},
				},
				charlotte: true,
				onremove: true,
				mark: true,
				marktext: "禁",
				intro: { content: "不能对$使用【杀】" },
			},
			low: {
				mod: {
					maxHandcard(player, num) {
						return num - player.countMark("xinfu_xionghuo_low");
					},
				},
				charlotte: true,
				onremove: true,
				mark: true,
				marktext: "减",
				intro: { content: "手牌上限-#" },
			},
		},
	},
	xinfu_shajue: {
		audio: 2,
		trigger: { global: "dying" },
		filter(event, player) {
			if (event.player == player) {
				return false;
			}
			const bool1 = !player.hasSkill("xinfu_xionghuo") || player.countMark("xinfu_xionghuo") < 3;
			const bool2 = event.player.hp < 0 && get.itemtype(event.parent.cards) == "cards" && event.parent.cards.some(card => get.position(card, true) == "o");
			return bool1 || bool2;
		},
		forced: true,
		async content(event, trigger, player) {
			if (!player.hasSkill("xinfu_xionghuo") || player.countMark("xinfu_xionghuo") < 3) {
				player.addMark("xinfu_xionghuo", 1);
			}
			if (trigger.player.hp < 0 && get.itemtype(trigger.parent.cards) === "cards" && trigger.parent.cards.some(card => get.position(card, true) === "o")) {
				player.gain({ cards: trigger.parent.cards.filter(card => get.position(card, true) === "o"), animate: "gain2" });
			}
		},
		ai: {
			combo: "xinfu_xionghuo",
		},
	},
	xinfu_jianjie: { audio: 3 },
	jianjie: {
		group: ["jianjie_use", "jianjie_die"],
		derivation: ["jianjie_huoji", "jianjie_lianhuan", "jianjie_yeyan"],
		audio: "xinfu_jianjie",
		trigger: {
			player: "phaseZhunbeiBegin",
		},
		forced: true,
		locked: false,
		filter(event, player) {
			return player.phaseNumber <= 1 && game.hasPlayer(current => current != player);
		},
		logAudio: () => ["xinfu_jianjie1.mp3", "xinfu_jianjie2.mp3"],
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget("荐杰：选择一名其他角色获得“龙印”", lib.filter.notMe, true)
				.set("ai", target => {
					return get.attitude(get.player(), target);
				})
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				player.line(target, "fire");
				lib.skill.jianjie.addMark("huoji", player, target);
				event.target = target;
				await game.delayx();
			} else {
				event.finish();
				return;
			}
			if (
				game.hasPlayer(current => {
					return current != player && current != event.target;
				})
			) {
				const result2 = await player
					.chooseTarget(
						"荐杰：选择一名其他角色获得“凤印”",
						function (card, player, target) {
							return target != player && target != _status.event.getParent().target;
						},
						true
					)
					.set("ai", target => {
						return get.attitude(get.player(), target);
					})
					.forResult();
				if (result2.bool) {
					const target = result2.targets[0];
					player.line(target, "thunder");
					lib.skill.jianjie.addMark("lianhuan", player, target);
					await game.delayx();
				}
			} else {
				event.finish();
			}
		},
		ai: {
			threaten: 3,
		},
		hasMark: (mark, player, target) => {
			if (!target) {
				return player.getStorage("jianjie_" + mark).length > 0;
			}
			return target.getStorage("jianjie_" + mark).includes(player);
		},
		addMark: (mark, player, target) => {
			mark = "jianjie_" + mark;
			target.addAdditionalSkill(`${mark}_${player.playerid}`, mark);
			target.markAuto(mark, [player]);
			game.log(player, "令", target, "获得了", `#g“${mark == "jianjie_huoji" ? "龙印" : "凤印"}”`);
		},
		removeMark: (mark, player, target, log) => {
			if (lib.skill.jianjie.hasMark(mark, player, target, log)) {
				mark = "jianjie_" + mark;
				target.removeAdditionalSkill(`${mark}_${player.playerid}`);
				target.unmarkAuto(mark, [player]);
				if (log) {
					game.log(target, "移去了", player, "给予的", `#g“${mark == "jianjie_huoji" ? "龙印" : "凤印"}”`);
				} else {
					game.log(player, "移去了", target, "的", `#g“${mark == "jianjie_huoji" ? "龙印" : "凤印"}”`);
				}
			}
		},
		subSkill: {
			use: {
				audio: ["xinfu_jianjie1.mp3", "xinfu_jianjie2.mp3"],
				enable: "phaseUse",
				usable: 1,
				filter(event, player) {
					if (player.phaseNumber <= 1) {
						return false;
					}
					const skill = lib.skill.jianjie;
					return game.hasPlayer(function (current) {
						return skill.hasMark("huoji", player, current) || skill.hasMark("lianhuan", player, current);
					});
				},
				filterTarget(card, player, target) {
					if (ui.selected.targets.length == 0) {
						const skill = lib.skill.jianjie;
						return skill.hasMark("huoji", player, target) || skill.hasMark("lianhuan", player, target);
					}
					return true;
				},
				selectTarget: 2,
				complexSelect: true,
				complexTarget: true,
				multitarget: true,
				prompt: "移动场上的“龙印”或“凤印”",
				targetprompt: ["失去印", "获得印"],
				async content(event, trigger, player) {
					const { targets } = event;
					const skill = lib.skill.jianjie;
					const bool1 = skill.hasMark("huoji", player, targets[0]),
						bool2 = skill.hasMark("lianhuan", player, targets[0]);
					let result;
					if (bool1 && bool2) {
						result = await player.chooseControl("龙印", "凤印").set("prompt", "选择要移动的“印”").forResult();
					} else {
						event._result = { control: bool1 ? "龙印" : "凤印" };
						result = event._result;
					}
					const mark = result.control == "龙印" ? "huoji" : "lianhuan";
					skill.removeMark(mark, player, targets[0]);
					skill.addMark(mark, player, targets[1]);
					if (skill.hasMark("huoji", player, targets[1]) && skill.hasMark("lianhuan", player, targets[1])) {
						game.broadcastAll(function () {
							if (lib.config.background_speak) {
								game.playAudio("skill", "xinfu_jianjie3");
							}
						});
					}
					await game.delayx();
				},
				ai: {
					order: 8,
					result: {
						target(player, target) {
							if (ui.selected.targets.length == 0) {
								return get.attitude(player, target) < 0 ? -999 : -3;
							} else {
								return target.countCards("h") + 1;
							}
						},
					},
					expose: 0.4,
				},
			},
			die: {
				audio: "xinfu_jianjie",
				trigger: { global: "die" },
				filter(event, player) {
					const skill = lib.skill.jianjie;
					return skill.hasMark("huoji", player, event.player) || skill.hasMark("lianhuan", player, event.player);
				},
				forced: true,
				logTarget: "player",
				logAudio: () => ["xinfu_jianjie1.mp3", "xinfu_jianjie2.mp3"],
				async content(event, trigger, player) {
					let result;
					if (lib.skill.jianjie.hasMark("huoji", player, trigger.player)) {
						result = await player
							.chooseTarget("荐杰：选择一名角色获得“龙印”", true)
							.set("ai", target => {
								return get.attitude(get.player(), target);
							})
							.forResult();
						if (result.bool) {
							const target = result.targets[0];
							player.line(target, "fire");
							lib.skill.jianjie.addMark("huoji", player, target);
							if (lib.skill.jianjie.hasMark("huoji", player, target) && lib.skill.jianjie.hasMark("lianhuan", player, target)) {
								game.broadcastAll(function () {
									if (lib.config.background_speak) {
										game.playAudio("skill", "xinfu_jianjie3");
									}
								});
							}
							await game.delayx();
						} else {
							event.finish();
							return;
						}
					}
					if (lib.skill.jianjie.hasMark("lianhuan", player, trigger.player)) {
						result = await player
							.chooseTarget("荐杰：选择一名角色获得“凤印”", true)
							.set("ai", target => {
								return get.attitude(get.player(), target);
							})
							.forResult();
						if (result.bool) {
							const target = result.targets[0];
							player.line(target, "thunder");
							lib.skill.jianjie.addMark("lianhuan", player, target);
							if (lib.skill.jianjie.hasMark("huoji", player, target) && lib.skill.jianjie.hasMark("lianhuan", player, target)) {
								game.broadcastAll(function () {
									if (lib.config.background_speak) {
										game.playAudio("skill", "xinfu_jianjie3");
									}
								});
							}
							await game.delayx();
						}
					} else {
						event.finish();
					}
				},
			},
			huoji: {
				audio: "huoji",
				marktext: "龙",
				intro: {
					name: "龙印",
					content: "<li>出牌阶段限三次。你可以将一张红色牌当作【火攻】使用，且你以此法使用【火攻】的作用效果改为“目标角色随机展示一张手牌A，然后你可以弃置一张与A颜色相同的牌，对目标造成1点火属性伤害”。<br><li>若你同时拥有“凤印”，则你视为拥有技能〖业炎〗。（发动〖业炎〗时，弃置所有“龙印”和“凤印”）",
				},
				inherit: "rehuoji",
				usable: 3,
				charlotte: true,
				viewAsFilter(player) {
					const storage = player.getStorage("jianjie_huoji");
					if (
						!storage.some(source => {
							return source.isIn() && source.hasSkill("jianjie");
						})
					) {
						return false;
					}
					return player.hasCard(card => get.color(card) == "red", "she");
				},
				group: ["jianjie_yeyan", "jianjie_huoji_effect"],
			},
			huoji_effect: {
				trigger: { player: "huogongBegin" },
				forced: true,
				popup: false,
				charlotte: true,
				filter(event, player) {
					return event.skill == "jianjie_huoji";
				},
				async content(event, trigger, player) {
					trigger.setContent(lib.skill.olhuoji.huogongContent);
				},
			},
			lianhuan: {
				audio: "lianhuan",
				marktext: "凤",
				intro: {
					name: "凤印",
					content: "<li>出牌阶段限三次。你可以将一张♣牌当作【铁索连环】使用或重铸，且你以此法使用【铁索连环】的目标数上限+1。<br><li>若你同时拥有“龙印”，则你视为拥有技能〖业炎〗。（发动〖业炎〗时，弃置所有“龙印”和“凤印”）",
				},
				charlotte: true,
				usable: 3,
				filter(event, player) {
					const storage = player.getStorage("jianjie_lianhuan");
					if (
						!storage.some(source => {
							return source.isIn() && source.hasSkill("jianjie");
						})
					) {
						return false;
					}
					if (!player.hasCard(card => get.suit(card) == "club", "she")) {
						return false;
					}
					return event.type == "phase" || event.filterCard({ name: "tiesuo" }, player, event);
				},
				hiddenCard(player, name) {
					return name == "tiesuo" && player.hasCard(card => get.suit(card) == "club", "she");
				},
				position: "hes",
				inherit: "lianhuan",
				group: ["jianjie_yeyan", "jianjie_lianhuan_effect"],
			},
			lianhuan_effect: {
				trigger: { player: "useCard2" },
				filter(event, player) {
					if (event.skill != "jianjie_lianhuan") {
						return false;
					}
					var info = get.info(event.card);
					if (info.allowMultiple == false) {
						return false;
					}
					if (event.targets && !info.multitarget) {
						if (
							game.hasPlayer(current => {
								return !event.targets.includes(current) && lib.filter.targetEnabled2(event.card, player, current);
							})
						) {
							return true;
						}
					}
					return false;
				},
				charlotte: true,
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					const result = await player
						.chooseTarget("是否为" + get.translation(trigger.card) + "额外指定一个目标？", (card, player, target) => {
							return !_status.event.sourcex.includes(target) && lib.filter.targetEnabled2(_status.event.card, player, target);
						})
						.set("sourcex", trigger.targets)
						.set("ai", function (target) {
							var player = _status.event.player;
							return get.effect(target, _status.event.card, player, player);
						})
						.set("card", trigger.card)
						.forResult();
					if (result.bool) {
						if (!event.isMine() && !event.isOnline()) {
							await game.delayex();
						}
						const targets = result.targets;
						player.line(targets, "thunder");
						trigger.targets.addArray(targets);
						game.log(targets, "也成为了", trigger.card, "的目标");
					} else {
						event.finish();
					}
				},
			},
			yeyan: {
				audio: "yeyan",
				inherit: "yeyan",
				filter(event, player) {
					const huoji = player.getStorage("jianjie_huoji"),
						lianhuan = player.getStorage("jianjie_lianhuan");
					return (
						huoji.length > 0 &&
						lianhuan.some(source => {
							return huoji.includes(source) && source.isIn() && source.hasSkill("jianjie");
						})
					);
				},
				async contentBefore(event, trigger, player) {
					player.awakenSkill(event.skill);
					const skill = lib.skill.jianjie;
					const huoji = player.getStorage("jianjie_huoji").slice(0);
					const lianhuan = player.getStorage("jianjie_lianhuan").slice(0);
					huoji.forEach(source => {
						skill.removeMark("huoji", source, player, true);
					});
					lianhuan.forEach(source => {
						skill.removeMark("lianhuan", source, player, true);
					});
				},
			},
		},
	},
	xinfu_yinshi: {
		audio: 2,
		trigger: { player: "damageBegin4" },
		forced: true,
		filter(event, player) {
			const skill = lib.skill.jianjie;
			if (skill.hasMark("huoji", player) || skill.hasMark("lianhuan", player)) {
				return false;
			}
			if (!player.hasEmptySlot(2)) {
				return false;
			}
			if (event.hasNature()) {
				return true;
			}
			return get.type(event.card, "trick") == "trick";
		},
		async content(event, trigger, player) {
			trigger.cancel();
		},
		ai: {
			notrick: true,
			nofire: true,
			nothunder: true,
			effect: {
				target(card, player, target, current) {
					const skill = lib.skill.jianjie;
					if (skill.hasMark("huoji", target) || skill.hasMark("lianhuan", target)) {
						return false;
					}
					if (player == target && get.subtype(card) == "equip2") {
						if (get.equipValue(card) <= 8) {
							return 0;
						}
					}
					if (!target.hasEmptySlot(2)) {
						return;
					}
					if (get.tag(card, "natureDamage")) {
						return "zeroplayertarget";
					}
					if (get.type(card) == "trick" && get.tag(card, "damage")) {
						return "zeroplayertarget";
					}
				},
			},
		},
	},
	xinfu_chenghao: {
		audio: 2,
		trigger: {
			global: "damageEnd",
		},
		filter(event, player) {
			return event.lianhuanable == true && event.player.isIn();
		},
		frequent: true,
		async content(event, trigger, player) {
			event.cards = game.cardsGotoOrdering(
				get.cards(
					game.countPlayer(function (current) {
						return current.isLinked();
					}) + 1
				)
			).cards;
			if (_status.connectMode) {
				game.broadcastAll(function () {
					_status.noclearcountdown = true;
				});
			}
			event.given_map = {};
			while (true) {
				let result;
				if (event.cards.length > 1) {
					result = await player
						.chooseCardButton("称好：请选择要分配的牌", true, event.cards, [1, event.cards.length])
						.set("ai", function (button) {
							if (ui.selected.buttons.length == 0) {
								return 1;
							}
							return 0;
						})
						.forResult();
				} else if (event.cards.length == 1) {
					event._result = { links: event.cards.slice(0), bool: true };
					result = event._result;
				} else {
					event.finish();
					return;
				}
				if (result.bool) {
					event.cards.removeArray(result.links);
					event.togive = result.links.slice(0);
					result = await player
						.chooseTarget("选择一名角色获得" + get.translation(result.links), true)
						.set("ai", function (target) {
							var att = get.attitude(_status.event.player, target);
							if (_status.event.enemy) {
								return -att;
							} else if (att > 0) {
								return att / (1 + target.countCards("h"));
							} else {
								return att / 100;
							}
						})
						.set("enemy", get.value(event.togive[0], player, "raw") < 0)
						.forResult();
				}
				if (result.targets.length) {
					const id = result.targets[0].playerid,
						map = event.given_map;
					if (!map[id]) {
						map[id] = [];
					}
					map[id].addArray(event.togive);
				}
				if (event.cards.length <= 0) {
					break;
				}
			}
			if (_status.connectMode) {
				game.broadcastAll(function () {
					delete _status.noclearcountdown;
					game.stopCountChoose();
				});
			}
			const list = [];
			for (const i in event.given_map) {
				const source = (_status.connectMode ? lib.playerOL : game.playerMap)[i];
				player.line(source, "green");
				list.push([source, event.given_map[i]]);
			}
			await game
				.loseAsync({
					gain_list: list,
					giver: player,
					animate: "draw",
				})
				.setContent("gaincardMultiple");
		},
	},
	xinfu_wuniang: {
		trigger: {
			player: ["useCard", "respond"],
		},
		audio: 2,
		direct: true,
		filter(event, player) {
			return event.card.name == "sha";
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("xinfu_wuniang"), "获得一名其他角色的一张牌，然后其和场上所有的“关索”摸一张牌。", function (card, player, target) {
					if (player == target) {
						return false;
					}
					return target.countGainableCards(player, "he") > 0;
				})
				.set("ai", function (target) {
					return 10 - get.attitude(_status.event.player, target);
				})
				.forResult();
			if (result.bool) {
				const target = result.targets[0];
				player.logSkill("xinfu_wuniang", target);
				player.line(target, "fire");
				event.draws = game.filterPlayer(function (current) {
					if (current == target) {
						return true;
					}
					return current.name == "guansuo" || current.name2 == "guansuo";
				});
				await player.gainPlayerCard(target, "he", true);
				await game.asyncDraw(event.draws, 1);
				await game.delay();
			} else {
				event.finish();
			}
		},
	},
	xinfu_xushen: {
		derivation: ["xinfu_zhennan"],
		audio: 2,
		subSkill: {
			count: {
				trigger: {
					player: "recoverBegin",
				},
				forced: true,
				silent: true,
				popup: false,
				filter(event, player) {
					if (!event.card || event.card.name != "tao") {
						return false;
					}
					if (!event.source || !event.source.hasSex("male")) {
						return false;
					}
					if (!player.isDying()) {
						return false;
					}
					if (
						game.hasPlayer(function (current) {
							return current.name == "guansuo" || current.name2 == "guansuo";
						})
					) {
						return false;
					}
					return true;
				},
				async content(event, trigger, player) {
					trigger.xinfu_xushen = true;
				},
				sub: true,
			},
		},
		group: ["xinfu_xushen_count"],
		trigger: {
			player: "recoverAfter",
		},
		limited: true,
		init(player) {
			player.storage.xinfu_xushen = false;
		},
		filter(event, player) {
			if (player.storage.xinfu_xushen) {
				return false;
			}
			if (player.isDying()) {
				return false;
			}
			return event.xinfu_xushen == true;
		},
		direct: true,
		skillAnimation: true,
		animationColor: "fire",
		async content(event, trigger, player) {
			const result = await trigger.source
				.chooseBool("【许身】：是否将自己的一张武将牌替换为“关索”？")
				.set("ai", function () {
					return false;
				})
				.forResult();
			if (result.bool) {
				player.awakenSkill(event.name);
				player.logSkill("xinfu_xushen", trigger.source);
				let controlResult;
				if (trigger.source.name2 != undefined) {
					controlResult = await trigger.source.chooseControl(trigger.source.name1, trigger.source.name2).set("prompt", "请选择要更换的武将牌").forResult();
				} else {
					event._result = { control: trigger.source.name1 };
					controlResult = event._result;
				}
				trigger.source.reinitCharacter(controlResult.control, "guansuo");
				await player.recover();
				player.addSkills("xinfu_zhennan");
			} else {
				event.finish();
			}
		},
		mark: true,
		intro: {
			content: "limited",
		},
	},
	xinfu_falu: {
		audio: 2,
		trigger: {
			player: ["loseAfter", "enterGame"],
			global: ["loseAsyncAfter", "phaseBefore"],
		},
		filter(event, player) {
			if (event.name.indexOf("lose") != 0) {
				return event.name != "phase" || game.phaseNumber == 0;
			}
			if (event.type != "discard" || event.getlx === false) {
				return false;
			}
			var evt = event.getl(player);
			for (var i = 0; i < evt.cards2.length; i++) {
				if (!player.hasMark("xinfu_falu_" + get.suit(evt.cards2[i]))) {
					return true;
				}
			}
			return false;
		},
		forced: true,
		async content(event, trigger, player) {
			if (trigger.name.indexOf("lose") !== 0) {
				for (const suit of lib.suit) {
					if (!player.hasMark(`xinfu_falu_${suit}`)) {
						player.addMark(`xinfu_falu_${suit}`);
					}
				}
				return;
			}
			const evt = trigger.getl(player);
			for (const card of evt.cards2) {
				const suit = get.suit(card);
				if (!player.hasMark(`xinfu_falu_${suit}`)) {
					player.addMark(`xinfu_falu_${suit}`);
				}
			}
		},
		ai: {
			combo: ["xinfu_dianhua", "zhenyi"],
			threaten(player, target) {
				//用不了this.combo，获取effect时ai被单独提出来this就丢失了（恼）
				return 1 + ["xinfu_dianhua", "zhenyi"].filter(skill => target.hasSkill(skill)).length;
			},
		},
		subSkill: {
			spade: {
				marktext: "♠︎️",
				intro: {
					name: "紫薇",
					content: "mark",
				},
			},
			heart: {
				marktext: "♥︎️",
				intro: {
					name: "玉清",
					content: "mark",
				},
			},
			club: {
				marktext: "♣︎️",
				intro: {
					name: "后土",
					content: "mark",
				},
			},
			diamond: {
				marktext: "♦︎",
				intro: {
					name: "勾陈",
					content: "mark",
				},
			},
		},
	},
	xinfu_dianhua: {
		audio: 2,
		trigger: { player: ["phaseZhunbeiBegin", "phaseJieshuBegin"] },
		filter(event, player) {
			return lib.suit.some(suit => player.hasMark(`xinfu_falu_${suit}`));
		},
		frequent: true,
		async content(event, trigger, player) {
			const num = lib.suit.filter(suit => player.hasMark(`xinfu_falu_${suit}`)).length;
			await player.chooseToGuanxing(num).set("prompt", "点化：点击或拖动将牌移动到牌堆顶或牌堆底");
		},
		ai: { combo: "xinfu_falu" },
	},
	xinfu_zhenyi: { audio: 2 },
	zhenyi: {
		audio: "xinfu_zhenyi",
		trigger: { player: "damageEnd" },
		filter(event, player) {
			return event.hasNature() && player.hasMark("xinfu_falu_diamond");
		},
		prompt2: "失去「勾陈♦」标记，从牌堆中随机获得每种类型的牌各一张",
		async content(event, trigger, player) {
			player.clearMark("xinfu_falu_diamond");
			let [gains, types] = [[], []];
			while (types.length < 3) {
				let card = get.cardPile2(card => !types.includes(get.type2(card)));
				if (card) {
					gains.push(card);
					types.push(get.type2(card));
				} else {
					break;
				}
			}
			if (gains.length > 0) {
				await player.gain(gains, "gain2");
			}
		},
		ai: {
			combo: "xinfu_falu",
			maixie: true,
			effect: {
				target(card, player, target) {
					if (get.tag(card, "damage") && (game.hasNature(card) || (card.name === "sha" && player.hasSkill("zhuque_skill")))) {
						if (!target.hasMark("xinfu_falu_heart") || player.hasSkillTag("jueqing", false, target)) {
							return;
						}
						let num = 1;
						if (get.attitude(player, target) > 0) {
							if (player.needsToDiscard()) {
								num = 0.7;
							} else {
								num = 0.5;
							}
						}
						if (target.hp >= 4) {
							return [1, num * 2];
						}
						if (target.hp == 3) {
							return [1, num * 1.5];
						}
						if (target.hp == 2) {
							return [1, num * 0.5];
						}
					}
				},
			},
		},
		group: ["zhenyi_spade", "zhenyi_club", "zhenyi_heart"],
		subSkill: {
			spade: {
				audio: "xinfu_zhenyi",
				trigger: { global: "judge" },
				filter(event, player) {
					return player.hasMark("xinfu_falu_spade");
				},
				async cost(event, trigger, player) {
					const str = `${get.translation(trigger.player)}的${trigger.judgestr || ""}判定为${get.translation(trigger.player.judging[0])}，是否发动【真仪】，失去「紫薇♠」标记并修改判定结果？`;
					const { control } = await player
						.chooseControl("黑桃5", "红桃5", "cancel2")
						.set("prompt", get.prompt(event.skill))
						.set("prompt2", str)
						.set("judging", trigger.player.judging[0])
						.set("ai", () => {
							const { player, judging } = get.event();
							const trigger = get.event().getTrigger();
							const results = trigger.judge({ name: judging.name, suit: "spade", number: 5 }) - trigger.judge(judging);
							const resulth = trigger.judge({ name: judging.name, suit: "heart", number: 5 }) - trigger.judge(judging);
							const attitude = get.attitude(player, trigger.player);
							if (attitude == 0 || (resulth == 0 && results == 0)) {
								return "cancel2";
							}
							if (attitude > 0) {
								if (results > 0) {
									return resulth > results ? "红桃5" : "黑桃5";
								} else if (resulth > 0) {
									return "红桃5";
								}
								return "cancel2";
							} else {
								if (results < 0) {
									return resulth < results ? "红桃5" : "黑桃5";
								} else if (resulth < 0) {
									return "红桃5";
								}
								return "cancel2";
							}
						})
						.forResult();
					event.result = {
						bool: control && control !== "cancel2",
						cost_data: control,
					};
				},
				logTarget: "player",
				async content(event, trigger, player) {
					player.clearMark("xinfu_falu_spade");
					player.popup(event.cost_data);
					const control = event.cost_data.startsWith("黑桃") ? "spade" : "heart";
					game.log(player, "将判定结果改为了", `#y${get.translation(control)}5`);
					trigger.fixedResult = {
						suit: control,
						color: get.color({ suit: control }),
						number: 5,
					};
				},
				ai: {
					expose: 0.5,
					rejudge: true,
					tag: { rejudge: 1 },
				},
			},
			club: {
				audio: "xinfu_zhenyi",
				enable: "chooseToUse",
				viewAsFilter(player) {
					if (player == _status.currentPhase) {
						return false;
					}
					return player.hasMark("xinfu_falu_club") && player.countCards("hes") > 0;
				},
				filterCard: true,
				position: "hes",
				viewAs: { name: "tao" },
				prompt: "失去「后土♣」标记，将一张牌当作【桃】使用",
				check(card) {
					return 15 - get.value(card);
				},
				log: false,
				async precontent(event, trigger, player) {
					player.logSkill("zhenyi_club");
					player.clearMark("xinfu_falu_club");
				},
			},
			heart: {
				audio: "xinfu_zhenyi",
				trigger: { source: "damageBegin1" },
				filter(event, player) {
					return player.hasMark("xinfu_falu_heart");
				},
				check(event, player) {
					if (get.attitude(player, event.player) >= 0) {
						return false;
					}
					return !event.player.hasSkillTag("filterDamage", null, {
						player: player,
						card: event.card,
					});
				},
				prompt2(event) {
					return "失去「玉清♥」标记，令即将对" + get.translation(event.player) + "造成的伤害+1";
				},
				logTarget: "player",
				async content(event, trigger, player) {
					player.clearMark("xinfu_falu_heart");
					trigger.num++;
				},
			},
		},
	},
	xinfu_zhennan: {
		audio: 2,
		trigger: {
			target: "useCardToTargeted",
		},
		filter(event, player) {
			return event.card.name == "nanman";
		},
		direct: true,
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt("xinfu_zhennan"), "对一名其他角色造成1-3点随机伤害", function (card, player, target) {
					return target != player;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					return get.damageEffect(target, player, player);
				})
				.forResult();
			if (result.bool && result.targets && result.targets.length) {
				await game.delay();
				player.logSkill("xinfu_zhennan", result.targets);
				let num = [1, 2, 3, 1, 1, 2].randomGet();
				if (get.isLuckyStar(player)) {
					num = 3;
				}
				//player.line(result.targets[0],'fire');
				await result.targets[0].damage(num);
			}
		},
		ai: {
			expose: 0.25,
		},
	},
	
	xinfu_guolun: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		filterTarget(card, player, target) {
			return target != player && target.countCards("h") > 0;
		},
		async content(event, trigger, player) {
			const { target } = event;
			const result = await player.choosePlayerCard(target, true, "h").forResult();
			event.cardt = result.cards[0];
			const showNext = target.showCards(event.cardt);
			const result2 = await player
				.chooseCard("he")
				.set("ai", function (card) {
					var event = _status.event.getParent(),
						player = event.player;
					var numt = get.number(event.cardt);
					var att = get.attitude(player, target);
					var value = get.value(event.cardt);
					var num = get.number(card);
					if (num < numt || att > 2) {
						return value + 6 - get.value(card);
					} else if (num == numt) {
						return value - get.value(card);
					}
					return -1;
				})
				.forResult();
			if (!result2.bool) {
				event.finish();
				return;
			}
			await player.showCards(result2.cards);
			event.cardp = result2.cards[0];
			await player.swapHandcards(target, [event.cardp], [event.cardt]);
			const nump = get.number(event.cardp, player);
			const numt = get.number(event.cardt, target);
			if (nump < numt) {
				await player.draw();
			} else if (nump > numt) {
				await target.draw();
			}
		},
		ai: {
			threaten: 1.5,
			order: 8,
			result: {
				player(player, target) {
					if (get.attitude(player, target) > 0) {
						return 1.5;
					}
					return 0.5;
				},
			},
		},
	},
	xinfu_zhanji: {
		audio: 2,
		trigger: {
			player: "gainAfter",
		},
		forced: true,
		filter(event, player) {
			if (!player.isPhaseUsing()) {
				return false;
			}
			return event.getParent().name == "draw" && event.getParent(2).name != "xinfu_zhanji";
		},
		async content(event, trigger, player) {
			player.draw({ nodelay: true });
		},
	},
	xinfu_songsang: {
		limited: true,
		skillAnimation: true,
		animationColor: "wood",
		audio: 2,
		derivation: "xinfu_zhanji",
		trigger: { global: "dieAfter" },
		logTarget: "player",
		async content(event, trigger, player) {
			player.awakenSkill(event.name);
			if (player.isDamaged()) {
				await player.recover();
			} else {
				await player.gainMaxHp();
			}
			player.addSkills("xinfu_zhanji");
		},
	},
	xinfu_jixu: {
		audio: 2,
		enable: "phaseUse",
		usable: 1,
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		filterTarget(card, player, target) {
			if (player == target) {
				return false;
			}
			if (ui.selected.targets.length) {
				return target.hp == ui.selected.targets[0].hp;
			}
			return true;
		},
		selectTarget: [1, Infinity],
		multitarget: true,
		multiline: true,
		async content(event, trigger, player) {
			const { targets } = event;
			targets.sort(lib.sort.seat);
			if (!event.num) {
				event.num = 0;
			}
			if (!event.caicuolist) {
				event.caicuolist = [];
			}
			while (event.num < targets.length) {
				const boolNext = targets[event.num].chooseBool("是否押杀？");
				boolNext.ai = function (event, player) {
					var evt = _status.event.getParent();
					if (get.attitude(targets[event.num], evt.player) > 0) {
						return evt.player.countCards("h", "sha") ? false : true;
					}
					return Math.random() < evt.player.countCards("h") / 4;
				};
				const result = await boolNext.forResult();
				if (result.bool) {
					targets[event.num].chat("有杀");
					game.log(targets[event.num], "认为", player, "#g有杀");
					if (!player.countCards("h", "sha")) {
						event.caicuolist.add(targets[event.num]);
					}
				} else {
					targets[event.num].chat("没杀");
					game.log(targets[event.num], "认为", player, "#y没有杀");
					if (player.countCards("h", "sha")) {
						event.caicuolist.add(targets[event.num]);
					}
				}
				event.num++;
				await game.delay();
			}
			player.popup(player.countCards("h", "sha") ? "有杀" : "没杀");
			game.log(player, player.countCards("h", "sha") ? "有杀" : "没杀");
			if (event.caicuolist.length == 0) {
				const evt = _status.event.getParent("phaseUse");
				if (evt && evt.name == "phaseUse") {
					evt.skipped = true;
					event.finish();
				}
			} else {
				const drawNext = player.draw(event.caicuolist.length);
				if (player.countCards("h", "sha")) {
					player.addTempSkill("jixu_sha");
					player.storage.jixu_sha = event.caicuolist;
					event.finish();
				} else {
					event.num = 0;
				}
				await drawNext;
				if (event.finished) {
					return;
				}
			}
			while (event.num < event.caicuolist.length) {
				const target = event.caicuolist[event.num];
				await player.discardPlayerCard(true, "he", target);
				event.num++;
			}
		},
		ai: {
			order() {
				return get.order({ name: "sha" }) + 0.1;
			},
			result: {
				target(player, target) {
					var raweffect = function (player, target) {
						if (player.countCards("h", "sha")) {
							return get.effect(target, { name: "sha" }, player, target);
						} else {
							var att = get.attitude(player, target);
							var nh = target.countCards("h");
							if (att > 0) {
								if (target.getEquip("baiyin") && target.isDamaged() && get.recoverEffect(target, player, player) > 0) {
									if (target.hp == 1 && !target.hujia) {
										return 1.6;
									}
									if (target.hp == 2) {
										return 0.01;
									}
									return 0;
								}
							}
							var es = target.getCards("e");
							var noe = es.length == 0 || target.hasSkillTag("noe");
							var noe2 = es.length == 1 && es[0].name == "baiyin" && target.isDamaged();
							var noh = nh == 0 || target.hasSkillTag("noh");
							if (noh && (noe || noe2)) {
								return 0;
							}
							if (att <= 0 && !target.countCards("he")) {
								return 1.5;
							}
							return -1.5;
						}
					};
					var num = game.countPlayer(function (current) {
						return current != player && current.hp == target.hp && raweffect(player, current) * get.attitude(player, current) > 0;
					});
					return raweffect(player, target) * Math.max(0, num - 1);
				},
			},
			expose: 0.4,
		},
	},
	jixu_sha: {
		audio: "xinfu_jixu",
		trigger: {
			player: "useCard",
		},
		onremove(player) {
			delete player.storage.jixu_sha;
		},
		filter(event, player) {
			if (event.card.name == "sha") {
				return game.hasPlayer(function (current) {
					return current != player && player.storage.jixu_sha.includes(current) && !event.targets.includes(current);
				});
			}
			return false;
		},
		forced: true,
		silent: true,
		popup: false,
		async content(event, trigger, player) {
			player.logSkill("xinfu_jixu");
			for (const target of player.storage.jixu_sha) {
				if (!trigger.targets.includes(target) && player.canUse("sha", target, false)) {
					player.line(target, trigger.card.nature);
					trigger.targets.push(target);
				}
			}
		},
	},
	
	
	
	qinguo_use: { audio: 2 },
	xinfu_qinguo: {
		group: "xinfu_qinguo_recover",
		audio: "qinguo_use",
		subfrequent: ["recover"],
		trigger: {
			player: "useCardEnd",
		},
		filter(event, player) {
			return get.type(event.card) == "equip";
		},
		direct: true,
		async content(event, trigger, player) {
			player.chooseUseTarget({ card: { name: "sha" }, prompt: get.prompt("xinfu_qinguo"), prompt2: "视为使用一张【杀】", addCount: false }).logSkill = "xinfu_qinguo";
		},
		subSkill: {
			recover: {
				audio: "qinguo_use",
				trigger: {
					player: "loseAfter",
					global: ["equipAfter", "addJudgeAfter", "gainAfter", "loseAsyncAfter", "addToExpansionAfter"],
				},
				prompt: "是否发动【勤国】回复1点体力？",
				filter(event, player) {
					if (player.isHealthy() || player.countCards("e") != player.hp) {
						return false;
					}
					var evt = event.getl(player);
					if (event.name == "equip" && event.player == player) {
						return event.cards.length != (evt.es?.length ?? 0);
					}
					return evt && evt.es.length;
				},
				frequent: true,
				async content(event, trigger, player) {
					player.recover();
				},
			},
		},
		ai: {
			effect: {
				target(card, player, target, current) {
					if (
						get.type(card) == "equip" &&
						!get.cardtag(card, "gifts") &&
						game.hasPlayer(function (current) {
							return target.canUse("sha", current);
						})
					) {
						return [1, 1.5];
					}
				},
			},
			noe: true,
			reverseEquip: true,
			skillTagFilter(player, tag, arg) {
				if (tag == "noe") {
					return player.countCards("e") == player.hp + 1;
				}
				return game.hasPlayer(function (current) {
					return player.canUse("sha", current);
				});
			},
		},
	},
	xinfu_jijun: {
		ai: {
			reverseEquip: true,
			effect: {
				target_use(card, player, target, current) {
					if (get.type(card) == "equip" && player == target && player == _status.currentPhase && get.subtype(card) == "equip1") {
						return [1, 3];
					}
				},
			},
			combo: "xinfu_fangtong",
		},
		audio: 2,
		trigger: {
			player: "useCardToPlayered",
		},
		frequent: true,
		filter(event, player) {
			if (player != _status.currentPhase) {
				return false;
			}
			if (event.getParent().triggeredTargets3.length > 1) {
				return false;
			}
			if (get.type(event.card) == "equip" && get.subtype(event.card) != "equip1") {
				return false;
			}
			if (event.targets.includes(player)) {
				return true;
			}
			return false;
		},
		async callback(event, trigger, player) {
			const { card } = event;
			player.addToExpansion({ cards: [card], animate: "gain2", gaintag: ["xinfu_jijun"] });
		},
		async content(event, trigger, player) {
			player.judge({
				judge: card => {
					return 1;
				},
			}).callback = lib.skill.xinfu_jijun.callback;
		},
		onremove(player, skill) {
			var cards = player.getExpansions(skill);
			if (cards.length) {
				player.loseToDiscardpile(cards);
			}
		},
		intro: {
			content: "expansion",
			markcount: "expansion",
			mark(dialog, content, player) {
				var content = player.getExpansions("xinfu_jijun");
				if (content && content.length) {
					dialog.addAuto(content);
					if (player == game.me || player.isUnderControl()) {
						var list = lib.skill.xinfu_fangtong.getAuto(player);
						if (list.length > 0) {
							dialog.addText("<li>推荐方案：" + get.translation(list[0]) + "+ " + get.translation(list.slice(1)));
						}
					}
				}
			},
		},
		marktext: "方",
	},
	xinfu_fangtong: {
		getAuto(player) {
			var hs = player.getCards("he");
			var ss = player.getExpansions("xinfu_jijun");
			var bool = false,
				max = Math.pow(2, ss.length),
				index,
				i;
			for (i = 0; i < hs.length; i++) {
				for (var j = 1; j < max; j++) {
					var num = get.number(hs[i]);
					index = j.toString(2);
					while (index.length < ss.length) {
						index = "0" + index;
					}
					for (var k = 0; k < ss.length; k++) {
						if (index[k] == "1") {
							num += get.number(ss[k]);
						}
					}
					if (num == 36) {
						bool = true;
						break;
					}
				}
				if (bool) {
					break;
				}
			}
			if (!bool) {
				return [];
			}
			var list = [hs[i]];
			for (var k = 0; k < ss.length; k++) {
				if (index[k] == "1") {
					list.push(ss[k]);
				}
			}
			return list;
		},
		audio: 2,
		trigger: {
			player: "phaseJieshuBegin",
		},
		filter(event, player) {
			return player.countCards("he") > 0 && player.getExpansions("xinfu_jijun").length > 0;
		},
		direct: true,
		skillAnimation: true,
		animationColor: "metal",
		async content(event, trigger, player) {
			const info = ["是否发动【方统】？"];
			info.push('<div class="text center">' + get.translation(player) + "的“方”</div>");
			info.push(player.getExpansions("xinfu_jijun"));
			if (player.countCards("h")) {
				info.push('<div class="text center">' + get.translation(player) + "的手牌区</div>");
				info.push(player.getCards("h"));
			}
			if (player.countCards("e")) {
				info.push('<div class="text center">' + get.translation(player) + "的装备区</div>");
				info.push(player.getCards("e"));
			}
			const next = player.chooseButton();
			next.set("createDialog", info);
			next.set("selectButton", function () {
				var num = 0;
				for (var i = 0; i < ui.selected.buttons.length; i++) {
					num += get.number(ui.selected.buttons[i]);
				}
				if (num == 36) {
					return ui.selected.buttons.length;
				}
				return ui.selected.buttons.length + 2;
			});
			next.set("filterButton", function (button) {
				var player = _status.event.player,
					cards = player.getExpansions("xinfu_jijun");
				if (ui.selected.buttons.length) {
					if (!cards.includes(button.link)) {
						return false;
					}
				} else if (cards.includes(button.link)) {
					return false;
				}
				var num = 0;
				for (var i = 0; i < ui.selected.buttons.length; i++) {
					num += get.number(ui.selected.buttons[i]);
				}
				return get.number(button.link) + num <= 36;
			});
			next.set("autolist", lib.skill.xinfu_fangtong.getAuto(player));
			next.set("processAI", function () {
				if (_status.event.autolist && _status.event.autolist.length > 0) {
					return {
						bool: true,
						links: _status.event.autolist,
					};
				}
				return { bool: false };
			});
			next.set("complexSelect", true);
			const result = await next.forResult();
			if (result.bool) {
				player.logSkill("xinfu_fangtong");
				const tothrow = [];
				const cards = result.links.slice(0);
				for (let i = 0; i < cards.length; i++) {
					if (get.position(cards[i]) == "x") {
						tothrow.push(cards[i]);
					} else {
						const discardNext = player.discard(cards[i]);
						discardNext.delay = false;
					}
				}
				const loseNext = player.loseToDiscardpile(tothrow);
				const result2 = await player
					.chooseTarget("选择一个目标并对其造成3点雷电伤害", true, function (card, player, target) {
						return target != player;
					})
					.set("ai", function (target) {
						return get.damageEffect(target, _status.event.player, _status.event.player, "thunder");
					})
					.forResult();
				const target = result2.targets[0];
				player.line(target, "thunder");
				await target.damage(3, "thunder");
			} else {
				event.finish();
			}
		},
		ai: {
			combo: "xinfu_jijun",
		},
	},
	xinfu_weilu: {
		audio: 2,
		trigger: {
			player: "damageEnd",
		},
		filter(event, player) {
			return event.source && event.source.isIn() && !player.getStorage("xinfu_weilu_effect").includes(event.source);
		},
		check(event, player) {
			return get.effect(event.source, { name: "losehp" }, player, player) >= 0;
		},
		forced: true,
		logTarget: "source",
		async content(event, trigger, player) {
			player.addTempSkill("xinfu_weilu_effect", { player: "die" });
			player.markAuto("xinfu_weilu_effect", [trigger.source]);
			game.delayx();
		},
		ai: {
			maixie_defend: true,
			threaten: 0.85,
			effect: {
				target(card, player, target) {
					if (player.hasSkillTag("jueqing", false, target)) {
						return;
					}
					return 0.9;
				},
			},
		},
		subSkill: {
			effect: {
				audio: "xinfu_weilu",
				trigger: { player: "phaseUseBegin" },
				charlotte: true,
				forced: true,
				logTarget(event, player) {
					return player.getStorage("xinfu_weilu_effect").filter(function (current) {
						return current.isIn() && current.hp > 1;
					});
				},
				async content(event, trigger, player) {
					const targets = player.getStorage("xinfu_weilu_effect");
					player.removeSkill("xinfu_weilu_effect");
					event.targets = targets.sortBySeat();
					while (targets.length > 0) {
						const target = targets.shift();
						if (target.isIn() && target.hp > 1) {
							event._delay = true;
							const num = target.hp - 1;
							player.markAuto("xinfu_weilu_recover", [[target, num]]);
							await target.loseHp(num);
						}
					}
					if (!event._delay) {
						event.finish();
						return;
					}
					player.addTempSkill("xinfu_weilu_recover", {
						player: ["phaseUseAfter", "phaseAfter"],
					});
					await game.delayx();
				},
				onremove: true,
				intro: { content: "已将$列入“威虏”战略打击目标" },
			},
			recover: {
				audio: "xinfu_weilu",
				charlotte: true,
				trigger: { player: "phaseUseEnd" },
				forced: true,
				filter(event, player) {
					var targets = player.getStorage("xinfu_weilu_recover");
					for (var i of targets) {
						if (i[0].isIn() && i[0].isDamaged()) {
							return true;
						}
					}
					return false;
				},
				onremove: true,
				logTarget(event, player) {
					var logs = [],
						targets = player.getStorage("xinfu_weilu_recover");
					for (var i of targets) {
						if (i[0].isIn() && i[0].isDamaged()) {
							logs.add(i[0]);
						}
					}
					return logs;
				},
				async content(event, trigger, player) {
					event.list = player.getStorage("xinfu_weilu_recover").slice(0);
					event.list.sort(function (a, b) {
						return lib.sort.seat(a[0], b[0]);
					});
					while (event.list.length > 0) {
						const group = event.list.shift();
						if (group[0].isIn() && group[0].isDamaged()) {
							await group[0].recover(group[1]);
							event._delay = true;
						}
					}
					if (!event._delay) {
						event.finish();
						return;
					}
					await game.delayx();
				},
			},
		},
	},
	xinfu_zengdao: {
		audio: 2,
		limited: true,
		enable: "phaseUse",
		filter(event, player) {
			return player.countCards("e") > 0;
		},
		filterTarget: lib.filter.notMe,
		skillAnimation: true,
		animationColor: "thunder",
		position: "e",
		filterCard: true,
		selectCard: [1, Infinity],
		discard: false,
		lose: false,
		allowChooseAll: true,
		async content(event, trigger, player) {
			const { target, cards } = event;
			player.awakenSkill(event.name);
			target.addToExpansion({ cards, source: player, animate: "give", gaintag: ["xinfu_zengdao2"] });
			target.addSkill("xinfu_zengdao2");
		},
		ai: {
			order() {
				var player = _status.event.player,
					num = 0;
				if (player.hasCard(card => get.value(card, player) < 0, "e")) {
					return 9;
				}
				for (var i = 1; i < 6; i++) {
					num += player.countEquipableSlot(i);
				}
				if (num <= 2) {
					return 9;
				}
				var targets = player.getStorage("xinfu_weilu_recover"),
					num = 0;
				if (
					player.hp <= 2 ||
					!game.hasPlayer(current => {
						if (player == current || get.attitude(player, current) < 0 || current.hp <= 1) {
							return false;
						}
						for (var arr of targets) {
							if (current == arr[0]) {
								break;
							}
						}
						return current.hp > 2 || current.countCards("hs") > 2;
					})
				) {
					return 1;
				}
				return 0;
			},
			result: {
				target(player, target) {
					if (target.hasValueTarget({ name: "sha", isCard: true })) {
						return ui.selected.cards.length;
					}
					return 0;
				},
			},
		},
	},
	xinfu_zengdao2: {
		trigger: { source: "damageBegin1" },
		forced: true,
		charlotte: true,
		sourceSkill: "xinfu_zengdao",
		filter(event, player) {
			return player.getExpansions("xinfu_zengdao2").length > 0;
		},
		async content(event, trigger, player) {
			const result = await player.chooseCardButton("将一张“刀”置入弃牌堆", player.getExpansions("xinfu_zengdao2"), true).forResult();
			if (result.bool) {
				trigger.num++;
				await player.loseToDiscardpile(result.links);
			}
		},
		marktext: "刀",
		intro: {
			content: "expansion",
			markcount: "expansion",
			onunmark(storage, player) {
				player.removeSkill("xinfu_zengdao2");
			},
		},
	},
	xinfu_guanwei: {
		audio: 2,
		usable: 1,
		init: () => {
			game.addGlobalSkill("xinfu_guanwei_ai");
		},
		onremove: () => {
			if (!game.hasPlayer(i => i.hasSkill("xinfu_guanwei", null, null, false), true)) {
				game.removeGlobalSkill("xinfu_guanwei_ai");
			}
		},
		trigger: { global: "phaseUseEnd" },
		filter(event, player) {
			var history = event.player.getHistory("useCard");
			var num = 0;
			var suit = false;
			for (var i = 0; i < history.length; i++) {
				var suit2 = get.suit(history[i].card);
				if (!lib.suit.includes(suit2)) {
					return false;
				}
				if (suit && suit != suit2) {
					return false;
				}
				suit = suit2;
				num++;
			}
			return num > 1;
		},
		async cost(event, trigger, player) {
			const { player: target } = trigger;
			event.result = await player
				.chooseToDiscard({
					prompt: get.prompt(event.skill, target),
					prompt2: "弃置一张牌，令其摸两张牌并进行一个额外的出牌阶段",
					position: "he",
					ai(card) {
						const { player, targetx } = get.event();
						if (get.attitude(player, targetx) < 1) {
							return 0;
						}
						return 9 - get.value(card);
					},
					chooseonly: true,
				})
				.set("targetx", target)
				.forResult();
		},
		logTarget: "player",
		async content(event, trigger, player) {
			const { player: target } = trigger;
			const { cards } = event;
			await player.modedDiscard(cards);
			player.line(target, "green");
			await target.draw(2);
			const evt = trigger.getParent("phase", true);
			if (evt) {
				evt.phaseList.splice(evt.num + 1, 0, `phaseUse|${event.name}`);
			}
		},
		ai: { expose: 0.5 },
		subSkill: {
			ai: {
				trigger: { player: "dieAfter" },
				filter: () => {
					return !game.hasPlayer(i => i.hasSkill("xinfu_guanwei", null, null, false), true);
				},
				silent: true,
				forceDie: true,
				async content(event, trigger, player) {
					game.removeGlobalSkill("xinfu_guanwei_ai");
				},
				ai: {
					effect: {
						player_use(card, player, target) {
							if (typeof card != "object" || !player.isPhaseUsing()) {
								return;
							}
							var hasPanjun = game.hasPlayer(function (current) {
								return (
									current.hasSkill("xinfu_guanwei") &&
									(!current.storage.counttrigger || !current.storage.counttrigger.xinfu_guanwei) &&
									get.attitude(current, player) >= 1 &&
									current.hasCard(function (card) {
										return get.value(card) < 7 || (current != game.me && !current.isUnderControl() && !current.isOnline() && get.value(card) < 9);
									}, "he")
								);
							});
							if (!hasPanjun) {
								return;
							}
							var suitx = get.suit(card);
							var history = player.getHistory("useCard");
							if (!history.length) {
								var val = 0;
								if (
									player.hasCard(function (cardx) {
										return get.suit(cardx) == suitx && card != cardx && (!card.cards || !card.cards.includes(cardx)) && player.hasValueTarget(cardx);
									}, "hs")
								) {
									val = [2, 0.1];
								}
								if (val) {
									return val;
								}
								return;
							}
							var num = 0;
							var suit = false;
							for (var i = 0; i < history.length; i++) {
								var suit2 = get.suit(history[i].card);
								if (!lib.suit.includes(suit2)) {
									return;
								}
								if (suit && suit != suit2) {
									return;
								}
								suit = suit2;
								num++;
							}
							if (suitx == suit && num == 1) {
								return [1, 0.1];
							}
							if (
								suitx != suit &&
								(num > 1 ||
									(num <= 1 &&
										player.hasCard(function (cardx) {
											return get.suit(cardx) == suit && player.hasValueTarget(cardx);
										}, "hs")))
							) {
								return "zeroplayertarget";
							}
						},
					},
				},
			},
		},
	},
	xinfu_gongqing_gz_panjun: { audio: 2 },
	xinfu_gongqing: {
		audio: 2,
		audioname2: { gz_panjun: "xinfu_gongqing_gz_panjun" },
		trigger: {
			player: ["damageBegin3", "damageBegin4"],
		},
		forced: true,
		filter(event, player, name) {
			if (!event.source) {
				return false;
			}
			var range = event.source.getAttackRange();
			if (name == "damageBegin3") {
				return range > 3;
			}
			return event.num > 1 && range < 3;
		},
		preHidden: true,
		async content(event, trigger, player) {
			trigger.num = event.triggername === "damageBegin4" ? 1 : trigger.num + 1;
		},
		ai: {
			filterDamage: true,
			skillTagFilter(player, tag, arg) {
				if (arg && arg.player) {
					if (arg.player.hasSkillTag("jueqing", false, player)) {
						return false;
					}
					if (arg.player.getAttackRange() < 3) {
						return true;
					}
				}
				return false;
			},
		},
	},
	xinfu_andong: {
		subSkill: {
			add: {
				sub: true,
				mod: {
					ignoredHandcard(card, player) {
						if (get.suit(card) == "heart") {
							return true;
						}
					},
					cardDiscardable(card, player, name) {
						if (name == "phaseDiscard" && get.suit(card) == "heart") {
							return false;
						}
					},
				},
			},
		},
		audio: 2,
		trigger: {
			player: "damageBegin4",
		},
		filter(event, player) {
			return event.source && event.source.isIn() && event.source != player;
		},
		logTarget: "source",
		async content(event, trigger, player) {
			let result;
			if (!trigger.source.countCards("h")) {
				event._result = { index: 1 };
				result = event._result;
			} else {
				result = await trigger.source
					.chooseControlList(["令" + get.translation(player) + "观看你的手牌，并获得其中所有的红桃牌。", "防止即将对" + get.translation(player) + "造成的伤害，并使自己本回合内的红桃手牌不计入手牌上限。"], true)
					.set("ai", function (event, player) {
						var target = _status.event.getParent().player;
						var player = _status.event.player;
						if (get.attitude(player, target) > 0) {
							return 1;
						}
						return 0;
					})
					.forResult();
			}
			if (result.index == 1) {
				trigger.cancel();
				trigger.source.addTempSkill("xinfu_andong_add");
				event.finish();
			} else {
				await player.viewHandcards(trigger.source);
				const cards = trigger.source.getCards("h");
				const togain = [];
				for (let i = 0; i < cards.length; i++) {
					if (get.suit(cards[i]) == "heart") {
						togain.push(cards[i]);
					}
				}
				if (togain.length) {
					await player.gain(togain, trigger.source, "giveAuto", "bySelf");
				}
			}
		},
	},
	xinfu_yingshi: {
		audio: 2,
		group: ["yingshi_die"],
		trigger: {
			player: "phaseUseBegin",
		},
		direct: true,
		filter(event, player) {
			return (
				player.countCards("he", { suit: "heart" }) > 0 &&
				!game.hasPlayer(function (current) {
					return current.hasSkill("yingshi_heart");
				})
			);
		},
		async content(event, trigger, player) {
			const result = await player
				.chooseTarget(get.prompt2("xinfu_yingshi"), function (card, player, target) {
					return target != player;
				})
				.set("ai", function () {
					return -1;
				})
				.forResult();
			if (result.bool) {
				const cards = player.getCards("he", { suit: "heart" });
				const target = result.targets[0];
				player.logSkill("xinfu_yingshi", target);
				target.addSkill("yingshi_heart");
				const expandNext = target.addToExpansion(cards, player, "give");
				expandNext.gaintag.add("xinfu_yingshi");
				await expandNext;
			}
		},
		marktext: "酬",
		intro: {
			markcount: "expansion",
			content: "expansion",
			onunmark(storage, player) {
				player.removeSkill("yingshi_heart");
			},
		},
	},
	yingshi_heart: {
		charlotte: true,
		trigger: { player: "damageEnd" },
		sourceSkill: "xinfu_yingshi",
		filter(event, player) {
			return event.source && event.source.isIn() && event.card && event.card.name == "sha" && player.getExpansions("xinfu_yingshi").length > 0;
		},
		forced: true,
		logTarget: "source",
		async content(event, trigger, player) {
			const result = await trigger.source.chooseCardButton("应势：选择获得一张“酬”", player.getExpansions("xinfu_yingshi"), true).forResult();
			if (result.bool) {
				await trigger.source.gain(result.links, player, "give");
			}
		},
	},
	yingshi_die: {
		audio: "xinfu_yingshi",
		forced: true,
		trigger: { global: "die" },
		logTarget: "player",
		sourceSkill: "xinfu_yingshi",
		filter(event, player) {
			return event.player.getExpansions("xinfu_yingshi").length > 0;
		},
		async content(event, trigger, player) {
			const target = trigger.player;
			player.gain({ cards: target.getExpansions("xinfu_yingshi"), source: target, animate: "give", bySelf: true });
		},
	},
	xinfu_duanfa: {
		init(player) {
			player.storage.xinfu_duanfa = 0;
		},
		audio: 2,
		enable: "phaseUse",
		position: "he",
		filter(card, player) {
			return player.storage.xinfu_duanfa < player.maxHp;
		},
		filterCard(card, player) {
			if (!lib.filter.cardDiscardable(card, player)) {
				return false;
			}
			return get.color(card) == "black";
		},
		selectCard() {
			var player = _status.event.player;
			return [1, player.maxHp - player.storage.xinfu_duanfa];
		},
		check(card) {
			return 6 - get.value(card);
		},
		delay: false,
		allowChooseAll: true,
		async content(event, trigger, player) {
			const { cards } = event;
			player.draw(cards.length);
			player.storage.xinfu_duanfa += cards.length;
		},
		group: "xinfu_duanfa_clear",
		subSkill: {
			clear: {
				trigger: {
					player: "phaseBefore",
				},
				forced: true,
				silent: true,
				popup: false,
				async content(event, trigger, player) {
					player.storage.xinfu_duanfa = 0;
				},
				sub: true,
			},
		},
		ai: {
			order: 1,
			result: {
				player: 1,
			},
		},
	},
	xinfu_youdi: {
		audio: 2,
		trigger: {
			player: "phaseJieshuBegin",
		},
		direct: true,
		filter(event, player) {
			return player.countCards("h") > 0;
		},
		async content(event, trigger, player) {
			let result = await player
				.chooseTarget(get.prompt2("xinfu_youdi"), function (card, player, target) {
					return player != target;
				})
				.set("ai", function (target) {
					var player = _status.event.player;
					if (player.countCards("h", "sha") > player.countCards("h") / 3 && player.countCards("h", { color: "red" }) > player.countCards("h") / 2) {
						return 0;
					}
					if (target.countCards("he") == 0) {
						return 0.1;
					}
					return -get.attitude(_status.event.player, target);
				})
				.forResult();
			if (result.bool) {
				const delayNext = game.delay();
				player.logSkill("xinfu_youdi", result.targets);
				event.target = result.targets[0];
				const discardNext = event.target.discardPlayerCard(player, "h", true);
				await delayNext;
				const discardResult = await discardNext.forResult();
				if (discardResult) {
					result = discardResult;
				}
				if (get.color(result.links[0]) != "black") {
					await player.draw("nodelay");
				}
				if (result.links[0].name != "sha" && event.target.countCards("he")) {
					await player.gainPlayerCard("he", event.target, true);
				}
			} else {
				event.finish();
			}
		},
		ai: {
			expose: 0.3,
			threaten: 1.4,
		},
	},
	xinfu_guanchao: {
		subSkill: {
			dizeng: {
				mark: true,
				marktext: "增",
				intro: {
					content: "单调递增",
				},
				trigger: {
					player: "useCard",
				},
				audio: "xinfu_guanchao",
				forced: true,
				mod: {
					aiOrder(player, card, num) {
						if (typeof card.number != "number") {
							return;
						}
						var history = player.getHistory("useCard", function (evt) {
							return evt.isPhaseUsing() && evt.getParent("phaseUse") === _status.event.getParent("phaseUse");
						});
						if (history.length == 0) {
							return num + 10 * (14 - card.number);
						}
						var num = get.number(history[0].card);
						if (!num) {
							return;
						}
						for (var i = 1; i < history.length; i++) {
							var num2 = get.number(history[i].card);
							if (!num2 || num2 <= num) {
								return;
							}
							num = num2;
						}
						if (card.number > num) {
							return num + 10 * (14 - card.number);
						}
					},
				},
				filter(event, player) {
					var history = player.getHistory("useCard", function (evt) {
						return evt.isPhaseUsing() && evt.getParent("phaseUse") === event.getParent("phaseUse");
					});
					if (history.length < 2) {
						return false;
					}
					var num = get.number(history[0].card);
					if (!num) {
						return false;
					}
					for (var i = 1; i < history.length; i++) {
						var num2 = get.number(history[i].card);
						if (!num2 || num2 <= num) {
							return false;
						}
						num = num2;
					}
					return true;
				},
				async content(event, trigger, player) {
					player.draw();
				},
				sub: true,
			},
			dijian: {
				mark: true,
				marktext: "减",
				intro: {
					content: "单调递减",
				},
				init(player) {
					player.storage.guanchao = 0;
				},
				onremove(player) {
					delete player.storage.guanchao;
				},
				trigger: {
					player: "useCard",
				},
				audio: "xinfu_guanchao",
				forced: true,
				mod: {
					aiOrder(player, card, num) {
						if (typeof card.number != "number") {
							return;
						}
						var history = player.getHistory("useCard", function (evt) {
							return evt.isPhaseUsing() && evt.getParent("phaseUse") === _status.event.getParent("phaseUse");
						});
						if (history.length == 0) {
							return num + 10 * card.number;
						}
						var num = get.number(history[0].card);
						if (!num) {
							return;
						}
						for (var i = 1; i < history.length; i++) {
							var num2 = get.number(history[i].card);
							if (!num2 || num2 >= num) {
								return;
							}
							num = num2;
						}
						if (card.number < num) {
							return num + 10 * card.number;
						}
					},
				},
				filter(event, player) {
					var history = player.getHistory("useCard", function (evt) {
						return evt.isPhaseUsing() && evt.getParent("phaseUse") === event.getParent("phaseUse");
					});
					if (history.length < 2) {
						return false;
					}
					var num = get.number(history[0].card);
					if (!num) {
						return false;
					}
					for (var i = 1; i < history.length; i++) {
						var num2 = get.number(history[i].card);
						if (!num2 || num2 >= num) {
							return false;
						}
						num = num2;
					}
					return true;
				},
				async content(event, trigger, player) {
					player.draw();
				},
				sub: true,
			},
		},
		audio: 2,
		trigger: {
			player: "phaseUseBegin",
		},
		direct: true,
		async content(event, trigger, player) {
			const list = ["递增", "递减", "取消"];
			const result = await player
				.chooseControl(list)
				.set("prompt", get.prompt2("xinfu_guanchao"))
				.set("ai", function () {
					return [0, 1].randomGet();
				})
				.forResult();
			switch (result.control) {
				case "递增": {
					player.logSkill("xinfu_guanchao");
					player.addTempSkill("xinfu_guanchao_dizeng", "phaseUseEnd");
					break;
				}
				case "递减": {
					player.logSkill("xinfu_guanchao");
					player.addTempSkill("xinfu_guanchao_dijian", "phaseUseEnd");
					break;
				}
				case "取消": {
					break;
				}
			}
		},
	},
	xinfu_xunxian: {
		usable: 1,
		audio: 2,
		trigger: {
			player: ["useCardAfter", "respond"],
		},
		filter(event, player) {
			if (
				get.itemtype(event.cards) !== "cards" ||
				!game.hasPlayer(current => {
					if (current === player) {
						return false;
					}
					return current.getHp() > player.getHp() || current.countCards("h") > player.countCards("h");
				})
			) {
				return false;
			}
			for (var i = 0; i < event.cards.length; i++) {
				if (event.cards[i].isInPile()) {
					return true;
				}
			}
			return false;
		},
		async cost(event, trigger, player) {
			event.result = await player
				.chooseTarget(get.prompt2(event.skill), (card, player, target) => {
					if (target === player) {
						return false;
					}
					return target.getHp() > player.getHp() || target.countCards("h") > player.countCards("h");
				})
				.set("ai", target => {
					let att = get.attitude(_status.event.player, target),
						name = _status.event.cards[0].name;
					if (att < 3) {
						return 0;
					}
					if (target.hasJudge("lebu")) {
						att /= 5;
					}
					if (name === "sha" && target.hasSha()) {
						att /= 5;
					}
					if (name === "wuxie" && target.needsToDiscard(_status.event.cards)) {
						att /= 5;
					}
					return att / (1 + get.distance(player, target, "absolute"));
				})
				.set("cards", trigger.cards)
				.forResult();
		},
		async content(event, trigger, player) {
			let list = [];
			for (let i = 0; i < trigger.cards.length; i++) {
				if (trigger.cards[i].isInPile()) {
					list.push(trigger.cards[i]);
				}
			}
			if (get.mode() !== "identity" || player.identity !== "nei") {
				player.addExpose(0.2);
			}
			event.targets[0].gain(list, "gain2").giver = player;
		},
	},
	xinfu_kannan: {
		audio: 2,
		enable: "phaseUse",
		usable(skill, player) {
			return player.hp;
		},
		filter(event, player) {
			return game.hasPlayer(current => lib.skill.xinfu_kannan.filterTarget(null, player, current));
		},
		filterTarget(card, player, target) {
			if (target.hasSkill("xinfu_kannan_phase")) {
				return false;
			}
			return player.canCompare(target);
		},
		async content(event, trigger, player) {
			const { target, name: skillName } = event;
			target.addTempSkill(skillName + "_phase");
			const { bool } = await player.chooseToCompare(target).forResult();
			if (bool) {
				player.tempBanSkill(skillName);
				player.addSkill(skillName + "_effect");
				player.addMark(skillName + "_effect", 1, false);
			} else {
				target.addSkill(skillName + "_effect");
				target.addMark(skillName + "_effect", 1, false);
			}
		},
		ai: {
			order() {
				return get.order({ name: "sha" }) + 0.4;
			},
			result: {
				target(player, target) {
					if (
						player.hasCard(function (card) {
							if (get.position(card) != "h") {
								return false;
							}
							var val = get.value(card);
							if (val < 0) {
								return true;
							}
							if (val <= 5) {
								return card.number >= 12;
							}
							if (val <= 6) {
								return card.number >= 13;
							}
							return false;
						})
					) {
						return -1;
					}
					return 0;
				},
			},
		},
		subSkill: {
			phase: { charlotte: true },
			effect: {
				charlotte: true,
				onremove: true,
				trigger: {
					player: "useCard",
				},
				filter(event) {
					return event.card?.name == "sha";
				},
				forced: true,
				popup: false,
				async content(event, trigger, player) {
					if (!trigger.baseDamage) {
						trigger.baseDamage = 1;
					}
					trigger.baseDamage += player.countMark(event.name);
					player.removeSkill(event.name);
				},
				intro: {
					content: "下一张杀的伤害基数+#",
				},
			},
		},
	},
	xinfu_tushe: {
		audio: 2,
		mod: {
			aiOrder(player, card, num) {
				if (get.tag(card, "multitarget")) {
					if (player.countCards("h", { type: "basic" })) {
						return num / 10;
					}
					return num * 10;
				}
				if (get.type(card) === "basic") {
					return num + 10;
				}
			},
			aiValue(player, card, num) {
				if (card.name === "zhangba") {
					return 114514;
				}
				if (["shan", "tao", "jiu"].includes(card.name)) {
					if (player.getEquip("zhangba") && player.countCards("hs") > 1) {
						return 0.01;
					}
					return num / 2;
				}
				if (get.tag(card, "multitarget")) {
					return num + game.players.length;
				}
			},
			aiUseful(player, card, num) {
				if (card.name === "zhangba") {
					return 114514;
				}
				if (get.name(card, player) === "shan") {
					if (
						player.countCards("hs", i => {
							if (card === i || (card.cards && card.cards.includes(i))) {
								return false;
							}
							return get.name(i, player) === "shan";
						})
					) {
						return -1;
					}
					return num / Math.pow(Math.max(1, player.hp), 2);
				}
			},
		},
		trigger: {
			player: "useCardToPlayered",
		},
		locked: false,
		frequent: true,
		filter(event, player) {
			if (get.type(event.card) == "equip") {
				return false;
			}
			if (event.getParent().triggeredTargets3.length > 1) {
				return false;
			}
			return event.targets.length > 0 && !player.countCards("h", { type: "basic" });
		},
		async content(event, trigger, player) {
			player.draw(trigger.targets.length);
		},
		ai: {
			presha: true,
			pretao: true,
			threaten: 1.8,
			effect: {
				player_use(card, player, target) {
					if (
						typeof card === "object" &&
						card.name !== "shan" &&
						get.type(card) !== "equip" &&
						!player.countCards("h", i => {
							if (card === i || (card.cards && card.cards.includes(i))) {
								return false;
							}
							return get.type(i) === "basic";
						})
					) {
						let targets = [],
							evt = _status.event.getParent("useCard");
						targets.addArray(ui.selected.targets);
						if (evt && evt.card == card) {
							targets.addArray(evt.targets);
						}
						if (targets.length) {
							return [1, targets.length];
						}
						if (get.tag(card, "multitarget")) {
							return [1, game.players.length - 1];
						}
						return [1, 1];
					}
				},
			},
		},
	},
	xinfu_limu: {
		mod: {
			targetInRange(card, player, target) {
				if (player.countCards("j") && player.inRange(target)) {
					return true;
				}
			},
			cardUsableTarget(card, player, target) {
				if (player.countCards("j") && player.inRange(target)) {
					return true;
				}
			},
			aiOrder(player, card, num) {
				if (get.type(card, null, player) == "trick" && player.canUse(card, player) && player.canAddJudge(card)) {
					return 15;
				}
			},
		},
		locked: false,
		audio: 2,
		enable: "phaseUse",
		discard: false,
		filter(event, player) {
			if (player.hasJudge("lebu")) {
				return false;
			}
			return player.countCards("hes", { suit: "diamond" }) > 0;
		},
		viewAs: { name: "lebu" },
		//prepare:"throw",
		position: "hes",
		filterCard(card, player, event) {
			const lebu = get.autoViewAs({ name: "lebu", cards: [card] }, [card]);
			return get.suit(card) == "diamond" && lib.filter.judge(lebu, player, player);
		},
		selectTarget: -1,
		filterTarget(card, player, target) {
			return player == target;
		},
		check(card) {
			var player = _status.event.player;
			if (!player.getEquip("zhangba")) {
				let damaged = player.maxHp - player.hp - 1;
				if (
					player.countCards("h", function (cardx) {
						if (cardx == card) {
							return false;
						}
						if (cardx.name == "tao") {
							if (damaged < 1) {
								return true;
							}
							damaged--;
						}
						return ["shan", "jiu"].includes(cardx.name);
					}) > 0
				) {
					return 0;
				}
			}
			if (card.name == "shan") {
				return 15;
			}
			if (card.name == "tao" || card.name == "jiu") {
				return 10;
			}
			return 9 - get.value(card);
		},
		onuse(links, player) {
			const next = game.createEvent("limu_recover", false, _status.event.getParent());
			next.player = player;
			next.setContent(async (event, trigger, player) => {
				await player.recover();
			});
		},
		ai: {
			result: {
				target(player, target) {
					if (player.countCards("hes", "zhangba")) {
						return player.countCards("h", { type: "basic" });
					}
					let res = lib.card.lebu.ai.result.target(player, target);
					if (player.countCards("hs", "sha") >= player.hp) {
						res++;
					}
					if (target.isDamaged()) {
						return res + 2 * Math.abs(get.recoverEffect(target, player, target));
					}
					return res;
				},
				ignoreStatus: true,
			},
			order(item, player) {
				if (player.hp > 1 && player.countCards("j")) {
					return 0;
				}
				return 12;
			},
			effect: {
				target(card, player, target) {
					if (target.isPhaseUsing() && typeof card === "object" && get.type(card, null, target) === "delay" && !target.countCards("j")) {
						let shas =
							target.getCards("hs", i => {
								if (card === i || (card.cards && card.cards.includes(i))) {
									return false;
								}
								return get.name(i, target) === "sha" && target.getUseValue(i) > 0;
							}) - target.getCardUsable("sha");
						if (shas > 0) {
							return [1, 1.5 * shas];
						}
					}
				},
			},
		},
	},
	//ol段煨 子右：R1+□🙌🏻😡↓→+□□□□😡🤜🏻power up！
	
};

export default skills;
