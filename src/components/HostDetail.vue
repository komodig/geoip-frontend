<template lang="pug">
tspan(
    :id="id",
    class="host-entry",
    ref="tspan",
)
</template>

<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
    name: 'HostDetail',
    props: {
        id: String,
        class: String,
    },
});
</script>

<style>
</style>
