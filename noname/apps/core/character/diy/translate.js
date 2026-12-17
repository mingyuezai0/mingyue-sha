import { lib, game, ui, get, ai, _status } from "noname";

const translates = {
	nsdiemou: "喋谋",
	nsdiemou_info: "锁定技，出牌阶段开始时，若“威”大于全场角色数，你移去所有“威”，减1点体力上限并摸X张牌。若X大于4，你翻面。（X为移去的“威”数）",
	nszhihuang: "制皇",
	nszhihuang_damage: "制皇",
	nszhihuang_info: "每回合限一次，当主公使用牌时，你可以移去一张“威”，然后获得此牌。锁定技，若你的手牌数大于主公，则你使用牌造成的伤害+1。",
	nsjuxian2: "据险",
	nsguolie2: "果烈",
	nsfengli2: "奉礼",
	visible_nsfengli: "奉礼",
	nsfuhuo2: "符火",
	nscangxi2: "藏玺",
	yiesheng: "回雪",
	yiesheng_info: "出牌阶段，你可以弃置任意数量的黑色手牌，然后摸等量的牌。",
	prp_zhugeliang_ab: "诸葛亮",
	junkyuheng: "驭衡",
	junkyuheng_info: '锁定技。①回合开始时，你须弃置任意张花色不同的牌，从<span style="font-family: yuanli">东吴命运线·改</span>中随机获得等量的技能。②回合结束时，你失去所有因〖驭衡①〗获得的技能，然后摸等量的牌。',
	junkdili: "帝力",
	junkdili_info: `觉醒技，当你获得技能后，若你拥有的技能数大于你的体力上限，则你减1点体力上限，选择失去任意个其他技能，然后获得以下技能中的前等量个：${get.poptip("junkshengzhi")}${get.poptip("junkquandao")}${get.poptip("junkchigang")}。`,
	junkshengzhi: "圣质",
	junkshengzhi_info: "锁定技，当你发动非锁定技后，你令你本回合使用的下一张牌无距离和次数限制。",
	junkquandao: "权道",
	junkquandao_info: "锁定技，当你使用【杀】或普通锦囊牌时，{若你手牌中的【杀】或普通锦囊牌的数量之差X不为0，则你弃置X张数量较多的一种牌}，然后你摸一张牌。",
	junkchigang: "持纲",
	junkchigang_info: "转换技，锁定技。判定阶段开始前，你取消此阶段。然后你获得一个额外的：阳，摸牌阶段；阴，出牌阶段。",
	junklangmie: "狼灭",
	junklangmie_info: "其他角色的结束阶段开始时，你可以选择一项：⒈若其本回合内使用过某种类型的牌超过一张，则你弃置一张牌并摸两张牌。⒉若其本回合累计造成过的伤害大于1，则你弃置一张牌，然后对其造成1点伤害。",
	ns_mengyou_ab: "孟优",
	ns_chengpu_ab: "程普",
	ns_sundeng_ab: "孙登",
	ns_duji_ab: "杜畿",
	junksijun: "肆军",
	junksijun_info: "准备阶段，若“黄”数大于牌堆的牌数，你可以移去所有“黄”，然后从牌堆中随机获得任意张点数之和为36的牌（若牌堆没有点数和为36的组合则获得牌堆顶点数和刚好超过36的牌组）。"
};

export default translates;
