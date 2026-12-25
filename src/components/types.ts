/*
 * shapes of the backend's responses (see hosts.ts)
 */
export interface Timestamp {
    id: number;
    timestamp: string;
    content_type: number | null;
    object_id: number | null;
}

// one entry of hosts/<country>/, only the fields used by the frontend
export interface Host {
    ip: string;
}

export interface Paginated<T> {
    count: number;
    next: string | null;
    previous: string | null;
    results: T[];
}

export interface HostStat {
    total_hosts: number;
    country_hosts: number;
    country_ratio: number;
}

export interface HostDetailed {
    id: number;
    ip: string;
    origin: string | null;
    directive: string | null;
    timestamps: Timestamp[];
    // whatever attributes the geolocation service returned
    geoip_detail: Record<string, unknown> | null;
    host_detail: { nmap: string } | null;
}

// country -> [timestamp, country, ip]
export type HostNews = Record<string, [string, string, string]>;

/*
 * frontend types
 */
export interface HostPage {
    ipArr: string[];
    page: number;
    count: number;
    next: string | null;
    previous: string | null;
}

export type OnPage = (info: HostPage) => void;

export interface Point {
    x: number;
    y: number;
}

// one svg path; countries may consist of several (AO_1-2, AO_2-2)
export interface Nation {
    id: string;
    class: string;
    d: string;
}

export interface TspanEntry {
    id: string;
    class?: string;
}

export type PageDirection = "left" | "in" | "right";

export interface PaginationEntry {
    id: string;
    class: string;
    points: string;
    dir: PageDirection;
}

export interface DockState {
    docked: boolean;
    name: string;
}

export interface View {
    scale: number;
    transX: number;
    transY: number;
}

