import * as ipdata from './hosts.ts';
import moment from 'moment';
import type { DockState, HostPage, OnPage, PaginationEntry, Point, TspanEntry } from './types.ts';

export const STATS_LINES = 3;
export const HOSTS_COUNT = 100;
export const NMAP_ID = 'nmap';

// tag-ids + classes
const CONTAINER_ID = "world-map";
const STAT_CONTAINER = "stat-container";
const NAV_CONTAINER = "nav-container";
const HOST_CONTAINER = "host-container";
const HOSTS_BOX = "nation-hosts-box";
const DETAIL_CONTAINER = "detail-container";
const DETAIL_BOX = "host-detail-box";
const DETAIL_TEXT = "host-detail-text";
const NMAP_BOX = "nmap-detail-box";
const NMAP_TEXT = "nmap-detail-text";
const SESSION_RGB_PREFIX = "rgb-";
const SCAN_MIN_LENGTH = 210;

const RIGHT_MENU_X = 1000;
const RIGHT_MENU_Y = 30;

// created elements' class to be removed on reset
const CONTEXT_CLASS = "nation-context";

// click-locking a country paints it white and fades the rest of the world
// down to violet; the fading itself is done by css transitions (see map.css)
const FOCUS_MODE_CLASS = "focus-mode";
const FOCUS_TARGET_CLASS = "focus-target";

/*
 * the colour fade runs first and the zoom is started once it is over, so the
 * highlight clearly leads the movement. keep in sync with the transition
 * durations of .focus-mode in map.css
 */
export const FOCUS_FADE_MS = 450;

// delay before a hovered country's host list is requested, so that sweeping
// the pointer across the map does not fire one request per country
const HOVER_DELAY = 120;

/*
 * every hover (and every reset) bumps hoverToken. async handlers capture the
 * token they were started with and drop their result if it no longer matches,
 * so a slow response for a country the pointer already left cannot fill the
 * shared host-container while a different country's box is on screen
 */
let hoverToken = 0;
let hoverTimer: ReturnType<typeof setTimeout> | undefined;

// bumped by every page request, so that only the last clicked page is shown
// when several page requests are in flight
let pageToken = 0;

export function requireElement(id: string): SVGElement {
    // for elements that are part of the SvgMap.vue template or known to exist
    let elem = document.getElementById(id);
    if(!elem)
        throw new Error("element not found: #" + id);
    return elem as Element as SVGElement;
}

function mapContainer(): SVGSVGElement {
    return requireElement(CONTAINER_ID) as SVGSVGElement;
}

function setAttr(elem: Element, name: string, value: string | number) {
    elem.setAttribute(name, String(value));
}


function boxLayout(x: number, y: number, name: string, boxid: string, width: number, height: number, fontSize: number) {
    let box = document.createElementNS("http://www.w3.org/2000/svg", "rect");

    // adjust box width if it is too small for name
    if ((name.length + 3) * (fontSize/2) > width)
        setAttr(box, "finalWidth", (name.length + 3) * (fontSize/2));
    else
        setAttr(box, "finalWidth", width);

    setAttr(box, "finalHeight", height);

    setAttr(box, "id", boxid);
    setAttr(box, "class", CONTEXT_CLASS);
    setAttr(box, "x", x);
    setAttr(box, "y", y);
    setAttr(box, "width", 1);
    setAttr(box, "height", 1);
    setAttr(box, "fill", "rgb(208,208,238)");
    setAttr(box, "fill-opacity", 0.7);
    setAttr(box, "stroke-width", 1);
    setAttr(box, "stroke", "black");

    return box;
}

function onelinerTextLayout(x: number, y: number, opacity: number, name: string, fontSize: number, textId: string, classId: string) {
    let text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    setAttr(text, "id", textId);
    setAttr(text, "class", classId);
    setAttr(text, "x", x + fontSize/2);
    setAttr(text, "y", y + fontSize*1.2);
    setAttr(text, "font-size", fontSize);
    text.textContent = name;
    setAttr(text, "fill-opacity", opacity);

    return text;
}

function createTextLayout(x: number, y: number, textArr: string[], fontSize: number, textId: string) {
    let text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    setAttr(text, "id", textId);
    setAttr(text, "class", CONTEXT_CLASS);
    setAttr(text, "x", x + fontSize/2);
    setAttr(text, "y", y + fontSize*1.2);
    for(let i=0; i < textArr.length; i++) {
        let row = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
        setAttr(row, "x", x + fontSize/2);
        setAttr(row, "y", y + fontSize+fontSize*1.2*i);
        setAttr(row, "font-size", fontSize);
        row.textContent = textArr[i];
        text.appendChild(row);
    }

    return text;
}

function useTextLayout(x: number, y: number, textArr: string[], fontSize: number, textId: string) {
    /*
     * re-use static text->tspan (or whatever) elements
     * by filling-in content (i.e. textContent) from REST-API
     * and switch element from hidden to visible
     * useful for elements defined with events in SvgMap.vue
     */
    let text = requireElement(textId);
    setAttr(text, "x", x + fontSize/2);
    setAttr(text, "y", y + fontSize*1.2);
    text.style.visibility = "visible";
    let children = Array.from(text.children);
    for(let i=0; i < children.length; i++) {
        children[i].textContent = (textArr[i] ? textArr[i] : "");
        setAttr(children[i], "font-size", fontSize);
        setAttr(children[i], "x", x + fontSize/2);
        setAttr(children[i], "dy", fontSize*1.1);
    }

    return text;
}

function usePaginationLayout(x: number, y: number, fontSize: number, svgId: string) {
    /*
     * re-use static svg->polygon elements
     * by setting attributes (e.g. graph points)
     */
    let svg = requireElement(svgId);
    svg.style.visibility = "visible";
    let children = Array.from(svg.children);
    setAttr(children[0], "points", `${x + fontSize},${y} ${x},${y + fontSize/2} ${x + fontSize},${y + fontSize}`); // "870,42 850,50 870,58"
    setAttr(children[1], "points", `${x + 2*fontSize},${y} ${x +  2*fontSize},${y + fontSize} ${x + 3*fontSize},${y + fontSize} ${x + 3*fontSize},${y}`); //"890,42, 890,58, 900,58 900,42"
    setAttr(children[2], "points", `${x + 4*fontSize},${y} ${x + 5*fontSize},${y + fontSize/2} ${x + 4*fontSize},${y + fontSize}`); // "920,42 940,50 920,58"

    return svg;
}

function growBox(boxId: string, action_callback: (progress: number) => void) {
    let startTime = 0;
    const totalTime = 200;
    // nested function
    const animateStep = (timestamp: number) => {
        if (!startTime) startTime = timestamp;
        // progress from 0 to 1 over totalTime
        const progress = (timestamp - startTime) / totalTime;
        // the box may have been removed mid-animation (pointer left the
        // country); stop instead of spinning for the rest of totalTime
        if (!document.getElementById(boxId))
            return;
        action_callback(progress);
        if (progress < 1) {
            window.requestAnimationFrame(animateStep);
        }
    }
    window.requestAnimationFrame(animateStep);
}

function createAnimatedBox(x: number, y: number, name: string, boxId: string, width: number, height: number, fontSize: number) {
    let container = mapContainer();

    // drop a leftover box of the same id, otherwise duplicate ids end up in the
    // DOM and getElementById() silently returns whichever comes first
    removeId(boxId);
    container.appendChild(boxLayout(x, y, name, boxId, width, height, fontSize));

    growBox(boxId, (progress) => {
        let box = requireElement(boxId);
        setAttr(box, 'width', Number(box.getAttribute('finalWidth')) * progress);
    });
    growBox(boxId, (progress) => {
        let box = requireElement(boxId);
        setAttr(box, 'height', Number(box.getAttribute('finalHeight')) * progress);
    });

    return container;
}

function middlePos(center: number, mouse: number) {
    if(mouse > center)
        return ((mouse - center) / 2) + center*0.7;
    else
        return ((center - mouse) / 2) + mouse*0.7;
}

function createNameBox(name: string, x: number, y: number, fontSize: number) {
    let container = createAnimatedBox(middlePos(600, x), middlePos(300, y), name, "nation-title-box", 100, fontSize*1.6, fontSize);
    container.appendChild(onelinerTextLayout(middlePos(600, x), middlePos(300, y), 1.0, name, fontSize, "nation-title", CONTEXT_CLASS));

    return container;
}

function hostsBoxHeight(ipArr: string[], fontSize: number) {
    return (ipArr.length+10)*fontSize;
}

function createRetrieveHostList(name: string, x: number, y: number, fontSize: number, token: number, onPage?: OnPage) {
    /*
     * creates animated boxes for country info and retrieves host list and statistics to be assigned
     * to vue data() in global element tables. onPage (optional) receives the pagination info of
     * the first page, see hostsByCountryAPI()
     */
    ipdata.hostsByCountryAPI(name).then((ip_dict) => {
        if(token !== hoverToken)
            return;
        if(onPage)
            onPage(ip_dict);
        let ipArr = ip_dict['ipArr'];
        if(ipArr.length > 0) {
            let container = createAnimatedBox(x, y+fontSize*2, name, HOSTS_BOX, 90, hostsBoxHeight(ipArr, fontSize), fontSize);
            retrieveStatInfo(name).then((statArr) => {
                if(token !== hoverToken || !statArr)
                    return;
                container.appendChild(useTextLayout(x, y + fontSize*1.5, statArr, fontSize-2, STAT_CONTAINER));
                container.appendChild(usePaginationLayout(x + fontSize, y + fontSize*6, fontSize-2, NAV_CONTAINER));
                container.appendChild(useTextLayout(x, y + fontSize*6, ipArr, fontSize-2, HOST_CONTAINER));
            })
        }
    })
    .catch((err) => console.log(err));
}

export function retrieveHostPage(name: string, page: number, fontSize: number): Promise<HostPage | null> {
    /*
     * re-fills the already visible host list with another page of the
     * hosts-by-country api. resolves to the pagination info (see
     * hostsByCountryAPI()), or null if the request failed or its result
     * became stale (country left, or a newer page requested meanwhile)
     */
    const token = hoverToken;
    const req = ++pageToken;

    return ipdata.hostsByCountryAPI(name, page).then((ip_dict) => {
        if(token !== hoverToken || req !== pageToken)
            return null;
        let ipArr = ip_dict['ipArr'];
        let box = document.getElementById(HOSTS_BOX);
        if(box) {
            let height = hostsBoxHeight(ipArr, fontSize);
            setAttr(box, "finalHeight", height);
            setAttr(box, "height", height);
        }
        useTextLayout(RIGHT_MENU_X, RIGHT_MENU_Y + fontSize*6, ipArr, fontSize-2, HOST_CONTAINER);
        return ip_dict;
    })
    .catch((err) => {
        console.log(err);
        return null;
    });
}

async function retrieveStatInfo(name: string): Promise<string[] | undefined> {
    let statArr: string[] = [];

    await ipdata.hostsTotalRateAPI(name).then(data => {
        if(data.country_hosts > 0) {
            statArr.push(String(data.country_hosts) + " of " + String(data.total_hosts));
            statArr.push("("  + String(data.country_ratio) + "%)");
            statArr.push("IP addresses:");
        }
    })
    .catch((err) => console.log(err));

    if(statArr.length != STATS_LINES)
        console.log("Error: adjust STATS_LINES to stats content len: " + String(statArr.length));
    else
        return statArr;
}

export function createRetrieveHostDetail(ev: MouseEvent, addr: string, fontSize: number) {
    let x = 700;
    let y = ev.clientY * 0.5;
    let boxHeight = 24 * fontSize

    cleanupDetails();

    ipdata.hostByAddrAPI(addr).then(hostData => {
        if(hostData.length > 0) {
            let container = createAnimatedBox(x, y, addr, DETAIL_BOX, 300, boxHeight, fontSize);

            let dArr = [addr, prettyDate(hostData[0]['timestamps'][0]['timestamp']), ""];
            for (const [key, value] of Object.entries(hostData[0]['geoip_detail'] ?? {})) {
                if(String(value).length > 0)
                    dArr.push(key + " : " + value);
            }
            container.appendChild(createTextLayout(x, y, dArr, fontSize, DETAIL_TEXT));
            if(hostData[0]['host_detail'] && hostData[0]['host_detail']['nmap'].length > SCAN_MIN_LENGTH) {
                container.appendChild(useTextLayout(x, (y+30+dArr.length*fontSize),
                        ["[ open scan details (length "+ hostData[0]['host_detail']['nmap'].length +") ]",],
                        fontSize, DETAIL_CONTAINER));
                requireElement(NMAP_ID).setAttribute("addr", addr);
            }
        }
    })
    .catch((err) => console.log(err));
}

export function createRetrieveMoreDetail(addr: string, fontSize: number, spanId: string) {
    const LINE_LENGTH = 85;
    let x = 230;
    let y = 20;

    cleanupScanDetails();

    if(spanId == NMAP_ID) {
        ipdata.hostByAddrAPI(addr).then(hostData => {
            let nmap = hostData[0]?.host_detail?.nmap;
            if(nmap) {
                let sArr = nmap.split("\n");
                sArr[0] = sArr[0].replace("Starting ", "");  // remove confusing first word
                let dArr = splitLineLength(sArr, LINE_LENGTH);
                let height = dArr.length * fontSize * 1.2;
                let container = createAnimatedBox(x, y, addr, NMAP_BOX, LINE_LENGTH*(fontSize*0.6), height, fontSize);
                container.appendChild(createTextLayout(x, y, dArr, fontSize, NMAP_TEXT));
            }
        })
        .catch((err) => console.log(err));
    }
}

function splitLineLength(sArr: string[], limit: number) {
    let dArr: string[] = [];
    sArr.forEach((line) => {
        if(line.length > limit) {
            let words = line.split(" ");
            let nstr = "";
            words.forEach((word) => {
                if((nstr.length + word.length) < limit) {
                    nstr += " " + word;
                }
                else {
                    dArr.push(nstr);
                    nstr = "";
                }
            });
            if(nstr.length) {
                dArr.push(nstr);
            }
        } else {
            dArr.push(line);
        }
    });
    return dArr;
}

function removeId(eid: string) {
    document.getElementById(eid)?.remove();
}

function cleanupScanDetails() {
    removeId(NMAP_BOX);
    removeId(NMAP_TEXT);
}

function cleanupDetails() {
    cleanupScanDetails();
    removeId(DETAIL_BOX);
    removeId(DETAIL_TEXT);
    requireElement(DETAIL_CONTAINER).style.visibility = "hidden";
}

function prettyDate(timestamp: string) {
    let end = timestamp.indexOf(".");
    let dateStr = timestamp.slice(0,end);
    return moment(Date.parse(dateStr)).format('lll');
}

export function createTitle() {
    let container = mapContainer();
    container.appendChild(onelinerTextLayout(87, 18, 0.5, 'zoom', 8, "zoom-hint", "title"));
    container.appendChild(onelinerTextLayout(450, 12, 0.5, 'click country to query detail  //  hold left button to drag map', 10, "page-hint", "title"));
    container.appendChild(onelinerTextLayout(170, 100, 0.4, 'incoming cyber attacks detected', 52, "page-title", "title"));

    ipdata.timestampAPI(1).then(data => {
        let pretty_date = prettyDate(data.timestamp);
        container.appendChild(onelinerTextLayout(700, 160, 0.6, "updated: " + pretty_date, 16, "page-subtitle", "title"));
    })
    .catch((err) => console.log(err));

    let maxNews = 10;
    ipdata.hostNewsAPI(maxNews).then(data => {
        const fontSize = 12;
        let y = 180;
        let opacity = 0.6;
        Object.keys(data).forEach((key, i) => {
            let text = onelinerTextLayout(750, y, opacity, String(data[key]), fontSize, "page-news-" + i, "title news-line");
            // staggered fade-in, the animation itself lives in map.css
            text.style.animationDelay = (i * 120) + "ms";
            container.appendChild(text);
            // one entry per line, stacked downwards
            y += fontSize;
            if(i >= maxNews/2) {
                opacity -= 0.1;
            }
        });
    })
    .catch((err) => console.log(err));
}

const DOCKED_NAME = 'docked' // the docked-flag's name
const NOTHING_DOCKED = ''

export function classDockUndock(name: string): DockState {
    /*
     * returns which country changed state and whether it is now docked, so
     * that the caller can drive the focus animation. note that clicking any
     * country while one is docked undocks the docked one, which is not
     * necessarily the one that was clicked
     */
    if(anythingDocked()) {
        //do undock country class
        let docked = dockedCountry() ?? NOTHING_DOCKED;
        sessionStorage.setItem(DOCKED_NAME, NOTHING_DOCKED);
        classReset(docked);
        return {"docked": false, "name": docked};
    } else {
        // dock
        sessionStorage.setItem(DOCKED_NAME, name);
        return {"docked": true, "name": name};
    }
}

export function focusColors(name: string) {
    /*
     * only toggles classes - the actual fading is left to css transitions so
     * that no javascript runs per frame
     */
    countryPaths(name).forEach(p => p.classList.add(FOCUS_TARGET_CLASS));
    mapContainer().classList.add(FOCUS_MODE_CLASS);
}

export function unfocusColors(name: string) {
    mapContainer().classList.remove(FOCUS_MODE_CLASS);
    countryPaths(name).forEach(p => p.classList.remove(FOCUS_TARGET_CLASS));
}

function countryPaths(name: string) {
    // exact match on the full name: a class lookup for "Guinea" would also
    // return "Equatorial Guinea" and "Papua New Guinea"
    return Array.from(document.querySelectorAll<SVGPathElement>(`[data-country="${CSS.escape(name)}"]`));
}

export function countryCenter(name: string): Point | null {
    /*
     * middle of the union of all paths of a country (some are split into
     * several paths, e.g. Angola). getBBox() reports untransformed geometry,
     * i.e. the same units the pan/zoom transform is expressed in
     */
    let paths = countryPaths(name);
    if(paths.length == 0)
        return null;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    paths.forEach(p => {
        let b = p.getBBox();
        minX = Math.min(minX, b.x);
        minY = Math.min(minY, b.y);
        maxX = Math.max(maxX, b.x + b.width);
        maxY = Math.max(maxY, b.y + b.height);
    });

    return {"x": (minX + maxX) / 2, "y": (minY + maxY) / 2};
}

export function visibleCenterPoint(fallbackX: number, fallbackY: number): Point {
    /*
     * the point (in map units) that currently sits in the middle of the
     * visible part of the svg. getScreenCTM() maps map units to client
     * pixels, so inverting it accounts for viewBox letterboxing, the window
     * size and how far the page is scrolled
     */
    let svg = mapContainer();
    let ctm = svg.getScreenCTM();
    if(!ctm)
        return {"x": fallbackX, "y": fallbackY};

    let r = svg.getBoundingClientRect();
    let pt = svg.createSVGPoint();
    pt.x = (Math.max(r.left, 0) + Math.min(r.right, window.innerWidth)) / 2;
    pt.y = (Math.max(r.top, 0) + Math.min(r.bottom, window.innerHeight)) / 2;

    let p = pt.matrixTransform(ctm.inverse());
    return {"x": p.x, "y": p.y};
}

// mouse travel (in screen pixels) before a press counts as a drag and not a click
const DRAG_THRESHOLD = 4;
const DRAGGING_CLASS = "dragging";

type OnPan = (transX: number, transY: number) => void;

interface DragState {
    startX: number;
    startY: number;
    transX: number;
    transY: number;
    pxPerUnit: number;
    moved: boolean;
    onPan: OnPan;
}

// state of a running left-button drag of the map, null otherwise
let drag: DragState | null = null;

export function startDrag(ev: MouseEvent, transX: number, transY: number, onPan: OnPan) {
    /*
     * pan the map by holding the left mouse button. onPan(transX, transY)
     * receives the new translation (in map units) on every mouse move.
     * move/up are tracked on window, so the drag keeps going when the
     * pointer leaves the svg or crosses the menus
     */
    if(ev.button !== 0)
        return;
    let ctm = mapContainer().getScreenCTM();
    if(!ctm)
        return;
    ev.preventDefault();  // no text selection / native image drag

    stopDrag();  // never stack listeners of an unfinished drag
    drag = {
        startX: ev.clientX,
        startY: ev.clientY,
        transX: transX,
        transY: transY,
        // client pixels per map unit, see visibleCenterPoint()
        pxPerUnit: ctm.a,
        moved: false,
        onPan: onPan,
    };
    window.addEventListener("mousemove", onDrag);
    window.addEventListener("mouseup", endDrag);
}

function onDrag(ev: MouseEvent) {
    if(!drag)
        return;
    let dx = ev.clientX - drag.startX;
    let dy = ev.clientY - drag.startY;
    if(!drag.moved) {
        if(Math.hypot(dx, dy) < DRAG_THRESHOLD)
            return;
        drag.moved = true;
        // the view has to follow the mouse directly, without the css transition
        mapContainer().classList.add(DRAGGING_CLASS);
    }
    drag.onPan(drag.transX + dx / drag.pxPerUnit, drag.transY + dy / drag.pxPerUnit);
}

function endDrag() {
    let moved = drag && drag.moved;
    stopDrag();
    if(!moved)
        return;

    // the click following a drag must not dock the country under the mouse
    let swallow = (e: MouseEvent) => e.stopPropagation();
    window.addEventListener("click", swallow, {capture: true, once: true});
    setTimeout(() => window.removeEventListener("click", swallow, {capture: true}), 0);
}

export function stopDrag() {
    /*
     * ends a drag without further side effects, e.g. when the map is unmounted
     */
    window.removeEventListener("mousemove", onDrag);
    window.removeEventListener("mouseup", endDrag);
    if(drag && drag.moved) {
        // may already be gone when called on unmount
        document.getElementById(CONTAINER_ID)?.classList.remove(DRAGGING_CLASS);
    }
    drag = null;
}

export function isDragging() {
    // true once the mouse has moved far enough for the press to be a drag
    return drag !== null && drag.moved;
}

export function dockedCountry(): string | null {
    return sessionStorage.getItem(DOCKED_NAME);
}

export function anythingDocked() {
    if(sessionStorage.getItem(DOCKED_NAME) == NOTHING_DOCKED)
        return false;
    else
        return true;
}

export function classHighlight(ev: MouseEvent, dim: string, name: string, transX: number, transY: number, fontSize: number, onPage?: OnPage) {
    if(anythingDocked())
        return;

    countryPaths(name).forEach(p => p.style.fill = "rgb(140,91,158)");
    /* get mouse coordinates (slightly modificated) */
    let x = (ev.clientX + transX) * 0.5;
    let y = (ev.clientY + transY) * 0.5;

    //var pArr = dim.split(" ", 3);
    //console.log(name + " x: " + pArr[1] + " y: " + pArr[2]);
    //console.log("mouse: " + x + " / " +y);

    // the name box is local and synchronous, so it stays immediate; only the
    // fetch-driven host list is debounced
    createNameBox(name, x, y, fontSize);

    const token = ++hoverToken;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => createRetrieveHostList(name, RIGHT_MENU_X, RIGHT_MENU_Y, fontSize, token, onPage), HOVER_DELAY);
}

export function classReset(name: string) {
    /*
     * remove animated box elements created by
     * classHighlight()
     */

    if(anythingDocked())
        return;

    // invalidate a pending or in-flight host list for the country being left
    clearTimeout(hoverTimer);
    hoverToken++;

    colorizeCountry(name);
    let container = mapContainer();
    let el = Array.from(document.getElementsByClassName(CONTEXT_CLASS));
    el.forEach(v => {
        container.removeChild(v);
    });

    /*
     * hide global elements containing Vue data() which are re-used by
     * classHighlight()
     */
    requireElement(STAT_CONTAINER).style.visibility = "hidden";
    requireElement(NAV_CONTAINER).style.visibility = "hidden";
    requireElement(HOST_CONTAINER).style.visibility = "hidden";
    requireElement(DETAIL_CONTAINER).style.visibility = "hidden";
}

function colorizeCountry(name: string) {
    let str_rgb_color = sessionStorage.getItem(SESSION_RGB_PREFIX + name.replace(/\ /g, "-"));
    countryPaths(name).forEach(p => p.style.fill = str_rgb_color ?? "");
}

async function weightedCountryColor(name: string) {
    let color_ratio = 1;
    await ipdata.hostsTotalRateAPI(name).then(data => {
        if(data.country_hosts > 0) {
            if(data.country_ratio > 1) {
                color_ratio = data.country_ratio;
            }
        }
    })
    .catch((err) => console.log(err));

    let res = "rgb(212,233,212)";
    if(color_ratio > 1) {
        res = "rgb(" + (200 - color_ratio*3).toFixed() + "," + (255) + "," + (200 - color_ratio*3).toFixed() + ")";
    }

    return res;
}

export function initPage() {
    sessionStorage.clear();
    sessionStorage.setItem(DOCKED_NAME, NOTHING_DOCKED);
    initCountryColors();
    hideExit();
}

export function preInitHostEntries() {
    let list: TspanEntry[] = [];
    for(let x = 0; x < HOSTS_COUNT; x++) {
        list.push({"id": "host-" + String(x)});
    }
    return list;
}

export function preInitStatEntries() {
    let list: TspanEntry[] = [];
    for(let x = 0; x < STATS_LINES; x++) {
        list.push({"id": "stats-line-" + String(x), "class": "stat-entry"});
    }
    return list;
}

export function preInitPaginEntries() {
    let polygons: PaginationEntry[] = [
        {"id": "nav-elem-1", "class": "pagination", "points": "", "dir": "left"},
        {"id": "nav-elem-2", "class": "pagination", "points": "", "dir": "in"},
        {"id": "nav-elem-3", "class": "pagination", "points": "", "dir": "right"},
    ];
    return polygons;
}

function initCountryColors() {
    let paths = document.querySelectorAll<SVGPathElement>("[data-country]");
    let countries: string[] = [];

    // make sure countries with multiple paths are only used once
    for(let x = 0; x < paths.length; x++) {
        let cname = paths[x].dataset.country;
        if(cname && !countries.includes(cname))
            countries.push(cname);
    }

    for(let x = 0; x < countries.length; x++) {
        let citem = SESSION_RGB_PREFIX + countries[x].replace(/\ /g, "-");
        weightedCountryColor(countries[x]).then((rgb_str) => {
            sessionStorage.setItem(citem, rgb_str);
            colorizeCountry(countries[x]);
        })
    }
}

export function hideExit() {
    let paths = document.querySelectorAll<SVGElement>(".exit");
    for(let x = 0; x < paths.length; x++) {
        paths[x].style.visibility = "hidden";
    }
}

export function unhideExit() {
    let paths = document.querySelectorAll<SVGElement>(".exit");
    for(let x = 0; x < paths.length; x++) {
        paths[x].style.visibility = "visible";
    }
}
