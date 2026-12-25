<template lang="pug">
.SvgMap
    svg(
        xmlns="http://www.w3.org/2000/svg",
        xmlns:xlink="http://www.w3.org/1999/xlink",
        version="1.1",
        width="100%",
        height="100%",
        :viewBox="`0 0 ${viewBoxW} ${viewBoxH}`",
        ref="svg",
        id="world-map",
    )
        rect#ocean(x="0", y="0", :width="viewBoxW", :height="viewBoxH", v-on:mousedown="onMapMouseDown")
        g(:style="mapTransform" ref="g" v-on:mousedown="onMapMouseDown")
            SvgMapPath(
                v-for="path in nations",
                :key="path.id",
                v-memo="[]",
                v-bind="path",
                v-on:mouseenter="show($event, path)",
                v-on:mouseleave="reset(path)",
                v-on:click="dockCountry(path)",
            )

        rect.hints(x="440", y="12", :width="282", :height="18", rx="10")
        g.analytics(v-on:click="openAnalytics")
            rect(x="80", y="470", :width="50", :height="50", rx="10")
            path.axes(d="M 88 478 L 88 512 L 122 512")
            path.graph(d="M 89.8 506.6 L 96.1 496.8 L 100.5 503.1 L 109.5 484.3 L 116.6 497.7 L 120.2 494.1")
        rect.zoom(x="86", y="16", :width="28", :height="58", rx="10")
        path.zoom(d="M 100 37 l 0 6")
        path.zoom(d="M 97 40 l 6 0")
        path.zoom(d="M 97 60 l 6 0")
        circle.zoom(cx="100" cy="40" r="7" v-on:click="zoomIn")
        circle.zoom(cx="100" cy="60" r="7" v-on:click="zoomOut")
        path.exit(d="M 1100 34 l 0 12" transform="rotate(45 1100 40)")
        path.exit(d="M 1094 40 l 12 0" transform="rotate(45 1100 40)")
        circle.exit(cx="1100" cy="40" r="10" v-on:click="undockCountry")
        text(id="stat-container")
            StatDetail(
                v-for="hs in stats",
                :key="hs.id",
                v-bind="hs",
            )
        svg(
            xmlns="http://www.w3.org/2000/svg",
            xmlns:xlink="http://www.w3.org/1999/xlink",
            version="1.1",
            width="100%",
            height="100%",
            :viewBox="`0 0 ${viewBoxW} ${viewBoxH}`",
            ref="svg",
            id="nav-container",
        )
            Pagination(
                v-for="polyg in pagenav",
                :key="polyg.id",
                v-bind="polyg",
                v-on:click="pagemove(polyg.dir)",
            )
        text(id="host-container")
            HostDetail(
                v-for="tspan in hosts",
                :key="tspan.id",
                v-bind="tspan",
                v-on:mouseenter="enterTspan(tspan)",
                v-on:mouseleave="leaveTspan(tspan)",
                v-on:click="detailBox($event, tspan)",
            )
        text(id="detail-container")
            HostDetail(
                v-for="tspan in details",
                :key="tspan.id",
                v-bind="tspan",
                v-on:mouseenter="enterTspan(tspan)",
                v-on:mouseleave="leaveTspan(tspan)",
                v-on:click="hostDetailBox(tspan)",
            )
</template>

<script lang="ts">
import { defineComponent } from "vue";
import SvgMapPath from "./SvgMapPath.vue";
import HostDetail from "./HostDetail.vue";
import StatDetail from "./StatDetail.vue";
import Pagination from "./Pagination.vue";
import * as svg_data from "./world.ts";
import {classHighlight,
    classReset,
    classDockUndock,
    anythingDocked,
    dockedCountry,
    hideExit,
    unhideExit,
    focusColors,
    unfocusColors,
    countryCenter,
    visibleCenterPoint,
    startDrag,
    stopDrag,
    isDragging,
    FOCUS_FADE_MS,
    preInitHostEntries,
    preInitStatEntries,
    preInitPaginEntries,
    createRetrieveHostDetail,
    retrieveHostPage,
    createRetrieveMoreDetail,
    NMAP_ID,
    requireElement,
} from "./map.ts"
import type { HostPage, Nation, PageDirection, PaginationEntry, TspanEntry } from "./types.ts";

interface View {
    scale: number;
    transX: number;
    transY: number;
}


// one zoom "step" of the +/- buttons; click-locking zooms in by 4 of them
const ZOOM_STEP = 0.2;
const MIN_SCALE = 0.2;
const FOCUS_ZOOM_STEPS = 4;

let countryHosts: TspanEntry[] = [];
let countryStats: TspanEntry[] = [];
let pagination: PaginationEntry[] = [];
let hostDetailAPIs: TspanEntry[] =  [{"id": NMAP_ID}];

export default defineComponent({
    name: 'SvgMap',
    components: {
        SvgMapPath,
        HostDetail,
        StatDetail,
        Pagination,
    },
    data() {
        return {
            viewBoxW: 1150,
            viewBoxH: 2000,
            transX: -140,
            transY: 40,
            scale: 0.7,
            fontSize: 12,
            nations: svg_data.NATIONS,
            hosts: countryHosts,
            stats: countryStats,
            pagenav: pagination,
            details: hostDetailAPIs,
            savedView: null as View | null,
            focusTimer: undefined as ReturnType<typeof setTimeout> | undefined,
            // pagination state of the host list shown in the right menu
            page: 1,
            hasPrevPage: false,
            hasNextPage: false,
        };
    },
    computed: {
        /*
         * driven as a css transform
         * a css transform on this single <g>
         * keeps pan/zoom off the javascript thread
         */
        mapTransform() {
            return {transform: `translate(${this.transX}px, ${this.transY}px) scale(${this.scale})`};
        },
    },
    setup() {
        countryHosts = preInitHostEntries();
        countryStats = preInitStatEntries();
        pagination = preInitPaginEntries();
        },
    beforeUnmount() {
        stopDrag();
    },
    methods: {
        applyView(scale: number, transX: number, transY: number) {
            // one assignment point for the whole view; css animates the rest
            this.scale = scale;
            this.transX = transX;
            this.transY = transY;
        },
        zoomBy(delta: number) {
            /*
             * zoom around the middle of the screen, so whatever the user is looking at stays put
             */
            let next = Math.max(MIN_SCALE, this.scale + delta);
            let c = visibleCenterPoint(this.viewBoxW / 2, this.viewBoxH / 2);
            this.applyView(next,
                c.x - (c.x - this.transX) * next / this.scale,
                c.y - (c.y - this.transY) * next / this.scale);
        },
        zoomIn() {
            this.zoomBy(ZOOM_STEP);
        },
        zoomOut() {
            this.zoomBy(-ZOOM_STEP);
        },
        onMapMouseDown(ev: MouseEvent) {
            startDrag(ev, this.transX, this.transY, (x, y) => this.applyView(this.scale, x, y));
        },
        focusCountry(name: string) {
            let center = countryCenter(name);
            if(!center)
                return;

            this.savedView = {"scale": this.scale, "transX": this.transX, "transY": this.transY};
            focusColors(name);

            // ...and only once the world has faded, move in on the country
            let next = this.scale + FOCUS_ZOOM_STEPS * ZOOM_STEP;
            clearTimeout(this.focusTimer);
            this.focusTimer = setTimeout(() => {
                let c = visibleCenterPoint(this.viewBoxW / 2, this.viewBoxH / 2);
                this.applyView(next, c.x - center.x * next, c.y - center.y * next);
            }, FOCUS_FADE_MS);
        },
        unfocusCountry(name: string) {
            clearTimeout(this.focusTimer);
            unfocusColors(name);
            if(this.savedView) {
                this.applyView(this.savedView.scale, this.savedView.transX, this.savedView.transY);
                this.savedView = null;
            }
        },
        setPageInfo(info: HostPage) {
            this.page = info.page;
            this.hasPrevPage = info.previous !== null;
            this.hasNextPage = info.next !== null;
        },
        resetPaging() {
            this.page = 1;
            this.hasPrevPage = false;
            this.hasNextPage = false;
        },
        show(ev: MouseEvent, el: Nation) {
            // countries crossed while dragging are not highlighted
            if(isDragging())
                return;
            // the host list of a hovered country always starts at page 1;
            // while a country is docked hovering does not change the list
            if(!anythingDocked())
                this.resetPaging();
            classHighlight(ev, el.d, el.class, this.transX, this.transY, this.fontSize,
                (info) => this.setPageInfo(info));
        },
        reset(el: Nation) {
            classReset(el.class);
        },
        openAnalytics() {
            window.open("https://tentakel.net:8080/analytics/");
        },
        toggleFocused(name: string) {
            let state = classDockUndock(name);
            if(state.docked)
                this.focusCountry(state.name);
            else
                this.unfocusCountry(state.name);
        },
        dockCountry(el: Nation) {
            if(!anythingDocked()) {
                this.toggleFocused(el.class);
                unhideExit();
            }
        },
        undockCountry() {
            this.toggleFocused('');
            hideExit();
            this.resetPaging();
        },
        hostDetailBox(tspan: TspanEntry) {
            let addr = requireElement(tspan.id).getAttribute("addr");
            if(addr)
                createRetrieveMoreDetail(addr, 12, tspan.id);
        },
        detailBox(ev: MouseEvent, tspan: TspanEntry) {
            createRetrieveHostDetail(ev, requireElement(tspan.id).textContent, 12);
        },
        enterTspan(tspan: TspanEntry) {
            requireElement(tspan.id).setAttribute("text-decoration", "underline");
        },
        leaveTspan(tspan: TspanEntry) {
            requireElement(tspan.id).setAttribute("text-decoration", "none");
        },
        pagemove(dir: PageDirection) {
            let target: number;
            if(dir == "left") {
                if(!this.hasPrevPage)
                    return;
                target = this.page - 1;
            }
            else if(dir == "right") {
                if(!this.hasNextPage)
                    return;
                target = this.page + 1;
            }
            else if(dir == "in") {
                // back to the first page
                if(this.page == 1)
                    return;
                target = 1;
            }
            else {
                console.log("error: pagemove: unknown dir");
                return;
            }

            // the nav buttons can only be reached with a country docked,
            // otherwise leaving the country hides the whole menu
            let docked = dockedCountry();
            if(!docked)
                return;

            retrieveHostPage(docked, target, this.fontSize).then((info) => {
                if(info)
                    this.setPageInfo(info);
            });
        }
    },
});
</script>

<style src="./map.css"></style>
