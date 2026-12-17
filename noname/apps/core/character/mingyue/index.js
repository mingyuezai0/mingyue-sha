import { lib, game, ui, get, ai, _status } from "noname";
import characters from "./character.js";
import pinyins from "./pinyin.js";
import skills from "./skill.js";
import translates from "./translate.js";
import characterTitles from "./characterTitle.js";
import characterIntros from "./intro.js";

game.import("character", function () {
	return {
		name: "mingyue",
		character: { ...characters },
		characterTitle: { ...characterTitles },
		characterIntro: { ...characterIntros },
		skill: { ...skills },
		translate: { ...translates },
		pinyins: { ...pinyins },
	};
});
