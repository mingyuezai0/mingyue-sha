import { createApp } from "vue";
import { lib, game, ui, get, _status } from "noname";
import HeroDraft from "./HeroDraft.vue";

export function returnLobby() {
	localStorage.removeItem("show_splash_off");
	localStorage.removeItem(lib.configprefix + "directstart");
	window.location.reload();
}

export function message(text, title = "提示", accept = "知道了", cancel = "", seats = null) {
	return new Promise(resolve => {
		const box = document.createElement("dialog");
		box.className = "moon-message";
		const heading = document.createElement("h2");
		heading.textContent = title;
		const body = document.createElement("p");
		body.textContent = text;
		const row = document.createElement("footer");
		box.append(heading, body, row);
		let selected = seats;
		if (seats !== null) {
			const field = document.createElement("fieldset");
			field.className = "moon-seats";
			const legend = document.createElement("legend");
			legend.textContent = "选择对局人数";
			field.appendChild(legend);
			for (const size of [5, 6, 8]) {
				const label = document.createElement("label");
				const input = document.createElement("input");
				input.type = "radio";
				input.name = "identity-seats";
				input.checked = size === selected;
				input.onchange = () => {
					selected = size;
				};
				const caption = document.createElement("span");
				caption.textContent = size + " 人场";
				label.append(input, caption);
				field.appendChild(label);
			}
			row.before(field);
		}
		for (const label of [cancel, accept].filter(Boolean)) {
			const button = document.createElement("button");
			button.textContent = label;
			button.onclick = () => box.close(label === accept ? "yes" : "no");
			row.appendChild(button);
		}
		box.addEventListener("keydown", e => e.stopPropagation());
		box.addEventListener(
			"close",
			() => {
				box.remove();
				resolve(box.returnValue === "yes" ? (selected ?? true) : false);
			},
			{ once: true }
		);
		document.body.appendChild(box);
		box.showModal();
	});
}
export const ask = (text, title = "请确认", accept = "确定") => message(text, title, accept, "取消");

export async function askIdentity(training = false) {
	const stored = Number(lib.config.mode_config.identity.player_number);
	const seats = await message("身份和座位将随机分配。", training ? "身份训练场" : "开始身份模式？", training ? "进入训练场" : "开始游戏", "取消", [5, 6, 8].includes(stored) ? stored : 8);
	if (!seats) return false;
	await new Promise(resolve => game.saveConfig("player_number", String(seats), "identity", resolve));
	return true;
}

// 座次以实际行动顺序为准，不能按玩家自己的屏幕位置编号。
export async function heroDraft(candidates, count = 1, first, role) {
	const mode = lib.config.mode,
		me = game.me;
	const leader = mode === "identity" || mode === "doudizhu";
	const isLord = leader && me.identity === "zhu";
	const names = { zhu: "主公", fan: "反贼", zhong: "忠臣", nei: "内奸", commoner: "平民" };
	if (mode === "doudizhu") role = isLord ? "地主" : "农民";
	else if (mode === "identity") role = names[me.identity] || get.translation(me.identity + "2");
	else if (mode === "single") role = me.identity === "zhu" ? "先手" : "后手";
	first ||= leader ? game.zhu : _status.firstAct || game.zhu;
	let seat = 1;
	for (let current = first; current && current !== me && seat < game.players.length; current = current.next) seat++;
	const taken = new Set(
		game.players
			.flatMap(p => [p.name1, p.name2])
			.filter(Boolean)
			.map(id => get.sourceCharacter(id))
	);
	const pool = Array.from(new Set(candidates))
		.filter(id => lib.character[id] && !taken.has(get.sourceCharacter(id)))
		.randomSort();
	if (pool.length < count) throw new Error("当前可选英雄不足，请检查将池设置");
	lib.init.onfree();
	const root = document.createElement("section");
	root.className = "draft-root";
	ui.window.appendChild(root);
	ui.window.classList.add("draft-open");
	let app;
	try {
		return await new Promise(resolve => {
			app = createApp(HeroDraft, {
				pool,
				mode,
				seat,
				role: role || "队员",
				count,
				training: _status.training,
				limit: isLord ? 6 : 5,
				finish: resolve,
				leave: async () => {
					if (await ask("离开后将放弃本次选将。", "返回大厅", "返回大厅")) returnLobby();
				},
			});
			app.mount(root);
		});
	} finally {
		app?.unmount();
		root.remove();
		ui.window.classList.remove("draft-open");
	}
}
