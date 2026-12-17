<template>
	<main class="draft-board" @keydown.stop @wheel.stop>
		<header>
			<section>
				<small>{{ training ? "训练场" : "明月杀" }} / {{ get.translation(mode) }}</small>
				<h1>选择英雄</h1>
			</section>
			<section class="draft-meta">
				<b>{{ role }}</b
				><span>你是 {{ seat }} 号位</span>
			</section>
			<button class="draft-leave" @click="leave">退出选将</button>
		</header>
		<section class="draft-lineup">
			<article v-for="(id, i) in slots" :key="i" :class="{ picked: selected.includes(id) }">
				<button class="draft-face" :aria-pressed="selected.includes(id)" @click="pick(id)">
					<div class="draft-image" :key="id" :ref="node => paint(node, id)"></div>
					<em>{{ get.translation(lib.character[id].group) }}</em
					><strong>{{ get.translation(id) }}</strong
					><small>♥ {{ lib.character[id].maxHp || lib.character[id].hp }}</small>
				</button>
				<button class="draft-refresh" :disabled="used[i] || !reserve.length" @click="refresh(i)">{{ used[i] ? "已刷新" : "↻ 刷新" }}</button>
			</article>
		</section>
		<footer>
			<section class="draft-detail">
				<h3>{{ get.translation(focus) }} <small>每个位置限刷新一次</small></h3>
				<p v-for="skill in lib.character[focus]?.skills" :key="skill">
					<b>{{ get.translation(skill) }}</b> {{ description(skill) }}
				</p>
			</section>
			<section class="draft-cta">
				<button v-if="training" @click="free = true">自由选将</button><button class="draft-ok" :disabled="selected.length !== count" @click="finish(selected.slice())">确认出战{{ count > 1 ? ` ${selected.length}/${count}` : "" }}</button>
			</section>
		</footer>
		<section v-if="free" class="draft-catalog">
			<header>
				<h2>自由选将</h2>
				<input type="search" placeholder="搜索英雄" v-model="query" /><button @click="free = false">返回选将</button>
			</header>
			<section>
				<button v-for="id in matches" :key="id" @click="chooseFree(id)">{{ get.translation(id) }}</button>
			</section>
		</section>
	</main>
</template>
<script setup>
import { ref, computed } from "vue";
import { lib, get } from "noname";
const props = defineProps({ pool: Array, count: Number, mode: String, role: String, seat: Number, training: Boolean, limit: Number, finish: Function, leave: Function });
const reserve = ref(props.pool.slice());
const slots = ref(reserve.value.splice(0, props.limit));
const selected = ref([slots.value[0]]);
const focus = ref(slots.value[0]);
const used = ref([]);
const free = ref(false),
	query = ref("");
const matches = computed(() => props.pool.filter(id => get.translation(id).includes(query.value.trim())));
const description = skill => String(lib.translate[skill + "_info"] || "").replace(/<[^>]*>/g, "");
function paint(node, id) {
	if (node && node.dataset.hero !== id) {
		node.dataset.hero = id;
		node.setBackground(id, "character");
	}
}
function pick(id) {
	focus.value = id;
	if (selected.value.includes(id)) {
		if (props.count > 1) selected.value.remove(id);
		return;
	}
	if (selected.value.length === props.count) selected.value.shift();
	selected.value.push(id);
}
function refresh(i) {
	if (used.value[i] || !reserve.value.length) return;
	const previous = slots.value[i];
	const id = reserve.value.shift();
	slots.value[i] = id;
	used.value[i] = true;
	if (selected.value.includes(previous)) selected.value.splice(selected.value.indexOf(previous), 1, id);
	focus.value = id;
}
function chooseFree(id) {
	if (!slots.value.includes(id)) {
		const i = Math.max(0, slots.value.indexOf(focus.value));
		selected.value.remove(slots.value[i]);
		slots.value[i] = id;
		reserve.value.remove(id);
	}
	if (!selected.value.includes(id)) pick(id);
	focus.value = id;
	free.value = false;
}
</script>
