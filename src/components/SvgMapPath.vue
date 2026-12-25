<template lang="pug">
g.SvgMapPath
    path(
        :d="d",
        :id="id",
        :data-country="class",
        ref="path",
    )
</template>

<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
    name: 'SvgMapPath',
    props: {
        id: String,
        class: String,
        d: String,
    },
});
</script>

<style scoped>
.SvgMapPath {
    fill: rgb(212,233,212);
    stroke: rgb(75, 45,115);
    stroke-width: 0.5;
}
</style>
