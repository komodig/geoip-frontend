<template lang="pug">
tspan(
    :id="id",
    :class="class",
    ref="tspan",
)
</template>

<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
    name: 'StatDetail',
    props: {
        id: String,
        class: String,
    },
});
</script>

<style>
tspan.stat-entry {
    font-weight: bold;
}
</style>
