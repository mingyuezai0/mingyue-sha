import { lib, game, ui, get, ai, _status } from "noname";

const characterFilters = {
	tianyu(mode) {
		return mode != "chess" && mode != "tafang" && mode != "stone";
	},
	
};

export default characterFilters;
