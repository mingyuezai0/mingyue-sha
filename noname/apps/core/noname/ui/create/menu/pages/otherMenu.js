import { menuContainer, menuxpages, menuUpdates, clickContainer } from "../index.js";
import { ui, game, get, lib, _status } from "noname";

export const otherMenu = function (/** @type { boolean | undefined } */ connectMenu) {
	if (connectMenu) {
		return;
	}
	const cacheMenuContainer = menuContainer;
	const cacheMenuxpages = menuxpages;
	/** @type { HTMLDivElement } */
	// @ts-expect-error ignore
	var start = cacheMenuxpages.shift();
	var rightPane = start.lastChild;
	var cheatButton = ui.create.div(".menubutton.round.highlight", "作", start);
	cheatButton.style.display = "none";
	var playButton = ui.create.div(".menubutton.round.highlight.hidden", "播", start);
	playButton.style.display = "none";
	playButton.style.left = "215px";
	playButton.style.transition = "opacity 0.3s";
	var deleteButton = ui.create.div(".menubutton.round.highlight.hidden", "删", start);
	deleteButton.style.display = "none";
	deleteButton.style.left = "275px";
	deleteButton.style.transition = "opacity 0.3s";
	var saveButton = ui.create.div(".menubutton.round.highlight.hidden", "存", start);
	saveButton.style.display = "none";
	saveButton.style.transition = "opacity 0.3s";

	/**
	 * @this { HTMLDivElement }
	 */
	var clickMode = function () {
		if (this.classList.contains("off")) {
			return;
		}
		var active = this.parentNode.querySelector(".active");
		if (active === this) {
			return;
		}
		if (active) {
			active.classList.remove("active");
			active.link?.remove();
		}
		active = this;
		this.classList.add("active");
		if (!this.link) {
			this._initLink();
		}
		rightPane.appendChild(this.link);
		if (this.type == "cheat") {
			cheatButton.style.display = "";
		} else {
			cheatButton.style.display = "none";
		}
		if (this.type == "video") {
			playButton.style.display = "";
			saveButton.style.display = "";
			deleteButton.style.display = "";
		} else {
			playButton.style.display = "none";
			saveButton.style.display = "none";
			deleteButton.style.display = "none";
		}
	};

	if (_status.training) {
		(function () {
			var norow2 = function () {
				var node = currentrow1;
				if (!node) {
					return false;
				}
				return node.innerHTML == "横置" || node.innerHTML == "翻面" || node.innerHTML == "换人" || node.innerHTML == "复活";
			};
			var checkCheat = function () {
				if (norow2()) {
					for (var i = 0; i < row2.childElementCount; i++) {
						row2.childNodes[i].classList.remove("selectedx");
						row2.childNodes[i].classList.add("unselectable");
					}
				} else {
					for (var i = 0; i < row2.childElementCount; i++) {
						row2.childNodes[i].classList.remove("unselectable");
					}
				}
				if (currentrow1 && currentrow1.innerHTML == "复活") {
					for (var i = 0; i < row3.childNodes.length; i++) {
						if (row3.childNodes[i].dead) {
							row3.childNodes[i].style.display = "";
						} else {
							row3.childNodes[i].style.display = "none";
							row3.childNodes[i].classList.remove("glow");
						}
						row3.childNodes[i].classList.remove("unselectable");
					}
				} else {
					for (var i = 0; i < row3.childElementCount; i++) {
						if (currentrow1 && currentrow1.innerHTML == "换人" && row3.childNodes[i].link == game.me) {
							row3.childNodes[i].classList.add("unselectable");
						} else {
							row3.childNodes[i].classList.remove("unselectable");
						}
						if (!row3.childNodes[i].dead) {
							row3.childNodes[i].style.display = "";
						} else {
							row3.childNodes[i].style.display = "none";
							row3.childNodes[i].classList.remove("glow");
						}
					}
				}
				if (currentrow1 && (currentrow2 || norow2()) && row3.querySelector(".glow")) {
					cheatButton.classList.add("glowing");
					return true;
				} else {
					cheatButton.classList.remove("glowing");
					return false;
				}
			};
			cheatButton.listen(function () {
				if (checkCheat()) {
					var num;
					if (currentrow2) {
						switch (currentrow2.innerHTML) {
							case "一":
								num = 1;
								break;
							case "二":
								num = 2;
								break;
							case "三":
								num = 3;
								break;
							case "四":
								num = 4;
								break;
							case "五":
								num = 5;
								break;
						}
					}
					var targets = [];
					var buttons = row3.querySelectorAll(".glow");
					for (var i = 0; i < buttons.length; i++) {
						targets.push(buttons[i].link);
					}
					while (targets.length) {
						var target = targets.shift();
						switch (currentrow1.innerHTML) {
							case "伤害":
								target.damage(num, "nosource");
								break;
							case "回复":
								target.recover(num, "nosource");
								break;
							case "摸牌":
								target.draw(num);
								break;
							case "弃牌":
								target.discard(target.getCards("he").randomGets(num));
								break;
							case "横置":
								target.link();
								break;
							case "翻面":
								target.turnOver();
								break;
							case "复活":
								target.revive(target.maxHp);
								break;
							case "换人": {
								if (_status.event.isMine()) {
									if (!ui.auto.classList.contains("hidden")) {
										setTimeout(function () {
											ui.click.auto();
											setTimeout(function () {
												ui.click.auto();
												game.swapPlayer(target);
											}, 500);
										});
									}
								} else {
									game.swapPlayer(target);
								}
								break;
							}
						}
					}
					if (ui.coin) {
						game.changeCoin(-20);
					}
					clickContainer.call(cacheMenuContainer, connectMenu);
				}
			});

			var page = ui.create.div("");
			cheatButton.innerHTML = "执行";
			var node = ui.create.div(".menubutton.large", "控制", start.firstChild, clickMode);
			node.link = page;
			node.type = "cheat";
			page.classList.add("menu-sym");

			var currentrow1 = null;
			var row1 = ui.create.div(".menu-cheat", page);
			var clickrow1 = function () {
				if (this.classList.contains("unselectable")) {
					return;
				}
				if (currentrow1 == this) {
					this.classList.remove("selectedx");
					currentrow1 = null;
				} else {
					this.classList.add("selectedx");
					if (currentrow1) {
						currentrow1.classList.remove("selectedx");
					}
					currentrow1 = this;
					if (this.innerHTML == "换人") {
						for (var i = 0; i < row3.childNodes.length; i++) {
							row3.childNodes[i].classList.remove("glow");
						}
					}
				}
				checkCheat();
			};
			var nodedamage = ui.create.div(".menubutton", "伤害", row1, clickrow1);
			var noderecover = ui.create.div(".menubutton", "回复", row1, clickrow1);
			var nodedraw = ui.create.div(".menubutton", "摸牌", row1, clickrow1);
			var nodediscard = ui.create.div(".menubutton", "弃牌", row1, clickrow1);
			var nodelink = ui.create.div(".menubutton", "横置", row1, clickrow1);
			var nodeturnover = ui.create.div(".menubutton", "翻面", row1, clickrow1);
			var noderevive = ui.create.div(".menubutton", "复活", row1, clickrow1);
			var nodereplace = ui.create.div(".menubutton", "换人", row1, clickrow1);
			if (!game.canReplaceViewpoint || !game.canReplaceViewpoint()) {
				nodereplace.classList.add("unselectable");
			}

			var currentrow2 = null;
			var row2 = ui.create.div(".menu-cheat", page);
			var clickrow2 = function () {
				if (this.classList.contains("unselectable")) {
					return;
				}
				if (currentrow2 == this) {
					this.classList.remove("selectedx");
					currentrow2 = null;
				} else {
					this.classList.add("selectedx");
					if (currentrow2) {
						currentrow2.classList.remove("selectedx");
					}
					currentrow2 = this;
				}
				checkCheat();
			};
			var nodex1 = ui.create.div(".menubutton", "一", row2, clickrow2);
			var nodex2 = ui.create.div(".menubutton", "二", row2, clickrow2);
			var nodex3 = ui.create.div(".menubutton", "三", row2, clickrow2);
			var nodex4 = ui.create.div(".menubutton", "四", row2, clickrow2);
			var nodex5 = ui.create.div(".menubutton", "五", row2, clickrow2);

			var row3 = ui.create.div(".menu-buttons.leftbutton.commandbutton", page);
			row3.style.marginTop = "3px";
			const waiting = ui.create.div(".config.indent", "请完成选将后再使用控制", page);
			var clickrow3 = function () {
				if (this.classList.contains("unselectable")) {
					return;
				}
				this.classList.toggle("glow");
				if (currentrow1 && currentrow1.innerHTML == "换人" && this.classList.contains("glow")) {
					if (this.link == game.me) {
						this.classList.remove("glow");
					}
					for (var i = 0; i < row3.childElementCount; i++) {
						if (row3.childNodes[i] != this) {
							row3.childNodes[i].classList.remove("glow");
						}
					}
				}
				checkCheat();
			};
			menuUpdates.push(function () {
				if (_status.video || _status.connectMode) {
					node.classList.add("off");
					if (node.classList.contains("active")) {
						clickContainer.call(cacheMenuContainer, false);
					}

					page.remove();
					cheatButton.remove();
					if (_status.video) {
						node.remove();
					}
					return;
				}
				var list = [];
				for (var i = 0; i < game.players.length; i++) {
					if (lib.character[game.players[i].name] || game.players[i].name1) {
						list.push(game.players[i]);
					}
				}
				for (var i = 0; i < game.dead.length; i++) {
					if (lib.character[game.dead[i].name] || game.dead[i].name1) {
						list.push(game.dead[i]);
					}
				}
				waiting.style.display = list.length ? "none" : "";
				cheatButton.style.display = list.length ? "" : "none";
				if (list.length) {
					row1.show();
					row2.show();
					row3.innerHTML = "";
					var buttons = ui.create.buttons(list, "player", row3, true);
					for (var i = 0; i < buttons.length; i++) {
						buttons[i].listen(clickrow3);
						if (game.dead.includes(buttons[i].link)) {
							buttons[i].dead = true;
						}
					}
					checkCheat();
				} else {
					row1.hide();
					row2.hide();
				}
				if (lib.config.mode == "identity" || lib.config.mode == "doudizhu") {
					if (
						game.notMe ||
						(game.me &&
							(game.me._trueMe ||
								game.hasPlayer(function (current) {
									return current._trueMe == game.me;
								}))) ||
						!game.phaseNumber ||
						_status.qianlidanji
					) {
						nodereplace.classList.add("unselectable");
					} else if (_status.event.isMine() && ui.auto.classList.contains("hidden")) {
						nodereplace.classList.add("unselectable");
					} else {
						nodereplace.classList.remove("unselectable");
					}
				}
				if (game.dead.length == 0) {
					noderevive.classList.add("unselectable");
				} else {
					noderevive.classList.remove("unselectable");
				}
				checkCheat();
			});
		})();
	} else {
		(function () {
			var page = ui.create.div("");
			var node = ui.create.div(".menubutton.large", "战绩", start.firstChild, clickMode);
			node.type = "rec";
			node._initLink = function () {
				node.link = page;
				page.style.paddingBottom = "10px";
				page.classList.add("record-cards");
				const art = { identity: "identity", versus: "guozhan", doudizhu: "doudizhu", single: "versus" };
				for (const id of lib.config.all.mode) {
					const card = document.createElement("article");
					card.className = "record-card";
					const img = document.createElement("img");
					img.src = lib.assetURL + "layout/mingyue/covers/" + art[id] + ".svg";
					const title = document.createElement("h3");
					title.textContent = get.translation(id);
					const stats = document.createElement("section");
					stats.style.whiteSpace = "pre-line";
					stats.textContent =
						lib.config.gameRecord[id]?.str
							?.replace(/<br\s*\/?>/gi, "\n")
							.replace(/^(新1v1|点将单挑|血战长坂坡|无限火力)：\s*/gm, "")
							.replace(/<[^>]+>/g, "")
							.trim() || "暂无战绩";
					const reset = document.createElement("button");
					reset.textContent = "重置战绩";
					reset.hidden = !lib.config.gameRecord[id]?.str;
					reset.onclick = async () => {
						if (!(await ui.create.ask("此操作不可撤销。", "重置" + get.translation(id) + "战绩？", "重置"))) return;
						lib.config.gameRecord[id] = { data: {} };
						game.saveConfig("gameRecord", lib.config.gameRecord);
						stats.textContent = "暂无战绩";
						reset.hidden = true;
					};
					card.append(img, title, stats, reset);
					page.appendChild(card);
				}
			};
			if (!get.config("menu_loadondemand")) {
				node._initLink();
			}
		})();
		(function () {
			if (!window.indexedDB || window.nodb) {
				return;
			}
			var page = ui.create.div("");
			var node = ui.create.div(".menubutton.large", "录像", start.firstChild, clickMode);
			node.type = "video";
			node._initLink = function () {
				node.link = page;
				var clickcapt = function () {
					var current = this.parentNode.querySelector(".videonode.active");
					if (current && current != this) {
						current.classList.remove("active");
					}
					if (this.classList.toggle("active")) {
						playButton.show();
						deleteButton.show();
						saveButton.show();
					} else {
						playButton.hide();
						deleteButton.hide();
						saveButton.hide();
					}
				};
				var staritem = function () {
					this.parentNode.classList.toggle("starred");
					var store = lib.db.transaction(["video"], "readwrite").objectStore("video");
					if (this.parentNode.classList.contains("starred")) {
						this.parentNode.link.starred = true;
					} else {
						this.parentNode.link.starred = false;
					}
					store.put(this.parentNode.link);
				};
				var createNode = function (video, before) {
					var node = ui.create.div(".videonode.menubutton.large", clickcapt);
					node.link = video;
					var nodename1 = ui.create.div(".menubutton.videoavatar", node);
					nodename1.setBackground(video.name1, "character");
					if (video.name2) {
						var nodename2 = ui.create.div(".menubutton.videoavatar2", node);
						nodename2.setBackground(video.name2, "character");
					}
					var date = new Date(video.time);
					var str = date.getFullYear() + "." + (date.getMonth() + 1) + "." + date.getDate() + " " + date.getHours() + ":";
					var minutes = date.getMinutes();
					if (minutes < 10) {
						str += "0";
					}
					str += minutes;
					ui.create.div(".caption", node).textContent = video.name[0];
					const label = String(video.name[1] || "").replace(/^(新1v1|点将单挑|血战长坂坡|无限火力|欢乐成双|统率三军|休闲斗地主|开黑斗地主|欢乐斗地主|兵临城下|智斗三国|忠胆英杰|3v3v2|官渡之战|守卫剑阁|同舟共济)/, get.translation(video.mode));
					ui.create.div(".text", node).append(str, document.createElement("br"), label);
					if (video.win) {
						ui.create.div(".victory", "胜", node);
					}

					if (before) {
						page.insertBefore(node, page.firstChild);
					} else {
						page.appendChild(node);
					}
					ui.create.div(".video_star", "★", node, staritem);
					if (video.starred) {
						node.classList.add("starred");
					}
				};
				for (var i = 0; i < lib.videos.length; i++) {
					createNode(lib.videos[i]);
				}

				if (!lib.videos.length) ui.create.div(".config.indent.empty-records", "暂无录像", page);
				var importVideoNode = ui.create.div(
					".config.switcher.pointerspan",
					'<span class="underlinenode slim ">导入录像...</span>',
					function () {
						this.nextSibling.classList.toggle("hidden");
					},
					page
				);
				importVideoNode.style.marginLeft = "12px";
				importVideoNode.style.marginTop = "3px";
				var importVideo = ui.create.div(".config.hidden", page);
				importVideo.style.whiteSpace = "nowrap";
				importVideo.style.marginBottom = "80px";
				importVideo.style.marginLeft = "13px";
				importVideo.style.width = "calc(100% - 30px)";
				importVideo.innerHTML = '<input type="file" accept="*/*" style="width:calc(100% - 40px)">' + '<button style="width:40px">确定</button>';
				importVideo.lastChild.onclick = function () {
					var fileToLoad = importVideo.firstChild.files[0];
					if (!fileToLoad) return;
					var fileReader = new FileReader();
					fileReader.onload = function (fileLoadedEvent) {
						var data = fileLoadedEvent.target.result;
						if (!data) {
							return;
						}
						try {
							data = JSON.parse(lib.init.decode(data));
						} catch (e) {
							console.log(e);
							ui.create.message("导入失败");
							return;
						}
						if (!data || !Array.isArray(data.video) || !Array.isArray(data.name) || !Number.isFinite(data.time) || !lib.config.all.mode.includes(data.mode)) {
							ui.create.message("录像格式无效或该模式已移除");
							return;
						}
						if (lib.videos.some(video => video.time === data.time)) {
							ui.create.message("录像已存在");
							return;
						}
						var store = lib.db.transaction(["video"], "readwrite").objectStore("video");
						var videos = lib.videos.slice(0);
						for (var i = 0; i < videos.length; i++) {
							if (videos[i].starred) {
								videos.splice(i--, 1);
							}
						}
						for (var deletei = 0; deletei < 5; deletei++) {
							if (parseInt(lib.config.video) > 0 && videos.length >= parseInt(lib.config.video) && videos.length) {
								var toremove = videos.pop();
								lib.videos.remove(toremove);
								store.delete(toremove.time);
								for (var i = 0; i < page.childNodes.length; i++) {
									if (page.childNodes[i].link == toremove) {
										page.childNodes[i].remove();
										break;
									}
								}
							} else {
								break;
							}
						}
						page.querySelector(".empty-records")?.remove();
						lib.videos.unshift(data);
						store.put(data);
						createNode(data, true);
					};
					fileReader.readAsText(fileToLoad, "UTF-8");
				};

				playButton.listen(function () {
					var current = this.parentNode.querySelector(".videonode.active");
					if (current) {
						if (!lib.config.all.mode.includes(current.link.mode)) return ui.create.message("此录像对应的模式已移除");
						game.playVideo(current.link.time, current.link.mode);
					}
				});
				deleteButton.listen(function () {
					var current = this.parentNode.querySelector(".videonode.active");
					if (current) {
						lib.videos.remove(current.link);
						var store = lib.db.transaction(["video"], "readwrite").objectStore("video");
						store.delete(current.link.time);
						current.remove();
						playButton.hide();
						deleteButton.hide();
						saveButton.hide();
						if (!lib.videos.length) ui.create.div(".config.indent.empty-records", "暂无录像", page);
					}
				});
				saveButton.listen(function () {
					var current = this.parentNode.querySelector(".videonode.active");
					if (current) {
						game.export(lib.init.encode(JSON.stringify(current.link)), "明月杀 - 录像 - " + current.link.name[0] + " - " + current.link.name[1]);
					}
				});
			};
			if (!get.config("menu_loadondemand")) {
				node._initLink();
			}
		})();
	}
	var active = start.firstChild.querySelector(".active");
	if (!active) {
		active = start.firstChild.firstChild;
		clickMode.call(active);
		return;
	}
	if (!active.link) {
		active._initLink();
	}
	rightPane.appendChild(active.link);
};
