const characters = {
	xing_dianwei: {
		sex: "male",
		group: "wei",
		hp: 4,
		skills: ["xingqiangxi", "xinghuzhu"],
		// 暂无专属配图与语音，先复用典韦的图片和阵亡音效，避免出现缺图/静音
		img: "image/character/dianwei.jpg",
		dieAudios: ["dianwei"],
	},
	dnmvp4b_xunyou: {
		sex: "male",
		group: "wei",
		hp: 4,
		skills: ["dnmvp4b_skill1", "dnmvp4b_ce"],
		names: "荀|攸",
	},
	mingyue_zhangliao: {
		sex: "male",
		group: "wei",
		hp: 3,
		maxHp: 4,
		skills: ["mingyue_zhangliao_tuxi", "mingyue_zhangliao_duorui"],
		names: "张|辽",
	},
	mingyue_liuchen: {
		sex: "male",
		group: "shu",
		hp: 3,
		maxHp: 4,
		hujia: 1,
		isZhugong: true,
		skills: ["mingyue_liuchen_qinwang", "mingyue_liuchen_zhanjue", "mingyue_liuchen_sizhi"],
		names: "刘|谌",
	},
};

export default characters;
