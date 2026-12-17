import { lib, game, ui, get, ai, _status } from "noname";

const dynamicTranslates = {
	rejueqing(player) {
		if (player.storage.rejueqing_rewrite) {
			return "锁定技，你即将造成的伤害均视为失去体力。";
		}
		return `当你对其他角色造成伤害时，你可以令此伤害值+X。若如此做，你失去X点体力，并于此伤害结算完成后修改${get.poptip("rejueqing")}（X为伤害值）。`;
	},
	
	
	jiaozhao(player) {
		var num = player.countMark("xindanxin");
		if (num > 2) {
			return "出牌阶段限两次，你可以将一张手牌当做任意基本牌或普通锦囊牌使用（你不能对自己使用此牌）。";
		}
		if (num > 1) {
			return "出牌阶段限一次，你可以将一张手牌当做任意基本牌或普通锦囊牌使用（你不能对自己使用此牌）。";
		}
		if (num > 0) {
			return "出牌阶段限一次，你可以展示一张手牌，然后选择距离最近的一名其他角色，该角色声明一张基本牌或普通锦囊牌的牌名。在此出牌阶段内，你可以将此手牌当声明的牌使用（你不能对自己使用此牌，且此牌不可被【无懈可击】响应）。";
		}
		return "出牌阶段限一次，你可以展示一张手牌，然后选择距离最近的一名其他角色，该角色声明一张基本牌的牌名。在此出牌阶段内，你可以将此手牌当声明的牌使用（你不能对自己使用此牌，且此牌不可被【无懈可击】响应）。";
	},
	
};

export default dynamicTranslates;
