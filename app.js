const countries = ["モンド", "璃月", "稲妻", "スメール", "フォンテーヌ", "ナタ", "ナド・クライ", "スネージナヤ"];
const independent = { 7: '淵下宮', 9: '層岩巨淵・地下鉱区', 34: '往日の海', 36: '古の聖山', 37: '空の神殿', 40: '霜月' };
const regions = [...countries, ...Object.values(independent)];
const regionOf = p => p.mapId === 2 ? p.country : independent[p.mapId];
const poolFor = s => points.filter(p => !s.length || s.includes(regionOf(p)));
const countryIds = { "モンド": 1, "璃月": 2, "稲妻": 3, "スメール": 4, "フォンテーヌ": 8, "ナタ": 11, "ナド・クライ": 13, "スネージナヤ": 16 };

function areaCandidates(p) {
    const out = [];
    function visit(a, path) {
        const names = [...path, a.name];
        const w = Math.abs(a.r_x - a.l_x), h = Math.abs(a.r_y - a.l_y);
        if (p.x >= Math.min(a.l_x, a.r_x) && p.x <= Math.max(a.l_x, a.r_x)
            && p.y >= Math.min(a.l_y, a.r_y) && p.y <= Math.max(a.l_y, a.r_y))
            out.push({ names, size: w * h, id: a.id });
        for (const c of a.children || [])
            visit(c, names);
    }
    for (const a of anchors[p.mapId] || []) {
        if (p.mapId === 2 && a.area_id !== countryIds[p.country])
            continue;
        visit(a, []);
    }
    return out.sort((a, b) => b.names.length - a.names.length || a.size - b.size || String(a.id).localeCompare(String(b.id)));
}

function areaNames(p) {
    const candidates = areaCandidates(p);
    return [...new Set([regionOf(p), ...(candidates[0]?.names || [])])];
}

function resultText(p) {
    return [...areaNames(p), p.label, ...(p.floor ? [p.floor] : [])].join('｜');
}

const $ = id => document.getElementById(id);
const status = $('status');
const selected = () => regions.filter((c, i) => $('country' + i).checked);

function update() {
    const s = selected();
    $('selection').textContent = '指定：' + s.length + '地域 ／ 抽選候補：' + poolFor(s).length + '箇所（再抽選時に反映）';
}

regions.forEach((c, i) => {
    const l = document.createElement('label'), input = document.createElement('input');
    input.type = 'checkbox';
    input.id = 'country' + i;
    input.checked = true;
    input.onchange = update;
    l.append(input, document.createTextNode(' ' + c));
    $(i < countries.length ? 'countries' : 'independent').append(l);
});

for (const [id, v] of [['all', true], ['none', false]])
    $(id).onclick = () => {
        regions.forEach((c, i) => $('country' + i).checked = v);
        update();
    };

$('pointCount').textContent = points.length;
update();

if (!window.L) {
    status.textContent = 'Leafletの読み込みに失敗しました。通信環境を確認してください。';
}
else {
    const crs = L.extend({}, L.CRS.Simple, { transformation: new L.Transformation(1, 0, 1, 0) });
    const map = L.map('map', { crs, minZoom: -4, maxZoom: 0, zoomAnimation: false });
    map.createPane('baseimage');
    map.getPane('baseimage').style.zIndex = 200;
    const layer = L.layerGroup().addTo(map), contextLayer = L.layerGroup().addTo(map);
    let current = null, activeMap = null, baseLayer = null, config = null;
    const xy = (x, y) => [y + config.origin[1], x + config.origin[0]];

    function imageAt(url, a, b, options = {}) {
        const im = L.imageOverlay(url, L.latLngBounds(a, b), options);
        im._reset = function () {
            const bounds = L.bounds(map.latLngToLayerPoint(a), map.latLngToLayerPoint(b));
            L.DomUtil.setPosition(this._image, bounds.min);
            const size = bounds.getSize();
            this._image.style.width = size.x + 'px';
            this._image.style.height = size.y + 'px';
        };
        return im;
    }

    function switchMap(id) {
        if (activeMap === id)
            return;
        if (baseLayer)
            map.removeLayer(baseLayer);
        activeMap = id;
        config = configs[id];
        map.setMinZoom(config.min_zoom);
        map.setMaxZoom(config.max_zoom);
        const [w, h] = config.total_size;
        map.setMaxBounds(null);
        status.textContent = '地図画像：読み込み中';
        if (config.image) {
            baseLayer = imageAt(config.image, [0, 0], [h, w], { pane: 'baseimage', attribution: 'HoYoLAB' });
            baseLayer.on('load', () => {
                if (activeMap === id)
                    status.textContent = '地図画像：読み込み成功';
            });
            baseLayer.on('error', () => {
                if (activeMap === id)
                    status.textContent = '地図画像：読み込み失敗';
            });
        }
        else {
            const tile = L.tileLayer('', { tileSize: 256, minZoom: config.min_zoom, maxZoom: 0, maxNativeZoom: -1, minNativeZoom: config.min_zoom, noWrap: true, bounds: [[0, 0], [h, w]], attribution: 'HoYoLAB' });
            const url = 'https://act-webstatic.hoyoverse.com/map_manage/map/' + id + '/' + config.map_version + '/';
            tile.getTileUrl = c => url + c.x + '_' + c.y + '_N' + (-c.z) + '.webp';
            let ok = 0, fail = 0;
            const report = () => {
                if (activeMap === id)
                    status.textContent = '地図画像：成功 ' + ok + ' / 失敗 ' + fail;
            };
            tile.on('tileload', () => { ok++; report(); });
            tile.on('tileerror', () => { fail++; report(); });
            baseLayer = tile;
        }
        baseLayer.addTo(map);
    }

    function refreshNearby() {
        contextLayer.clearLayers();
        if (!current || !config)
            return;
        const bounds = map.getBounds().pad(.1);
        for (const q of points) {
            if (q.mapId !== activeMap || q.id === current.id)
                continue;
            if (current.group) {
                if (q.group?.group_id !== current.group.group_id || q.group?.floor_id !== current.group.floor_id)
                    continue;
            }
            else if (q.group)
                continue;
            const pos = xy(q.x, q.y);
            if (!bounds.contains(pos))
                continue;
            L.marker(pos, { icon: L.icon({ iconUrl: q.icon, iconSize: [23, 23], iconAnchor: [11.5, 11.5] }), zIndexOffset: -1000 }).bindTooltip(q.label).addTo(contextLayer);
        }
    }
    map.on('moveend zoomend', refreshNearby);

    function draw() {
        const s = selected(), pool = poolFor(s);
        if (!pool.length)
            return;
        const p = pool[Math.floor(Math.random() * pool.length)];
        layer.clearLayers();
        contextLayer.clearLayers();
        current = null;
        switchMap(p.mapId);
        current = p;
        map.getContainer().classList.toggle('underground-active', !!p.overlay?.url);
        const pos = xy(p.x, p.y);
        map.setView(pos, -1, { animate: false });

        const floorLabel = (p.kind === 'air' ? '空中階層：' : '地下・特殊階層：') + (p.floor || '名称なし');
        $('floorStatus').textContent = p.overlay?.url ? floorLabel + '（読み込み中）' : p.group ? '特殊階層：対応画像なし' : '通常マップ';
        if (p.overlay?.url) {
            const o = p.overlay;
            const im = imageAt(o.url, xy(o.l_x, o.l_y), xy(o.r_x, o.r_y), { zIndex: 10 });
            im.on('load', () => {
                if (current === p)
                    $('floorStatus').textContent = floorLabel;
            });
            im.on('error', () => {
                if (current === p) {
                    map.getContainer().classList.remove('underground-active');
                    $('floorStatus').textContent = floorLabel + '（画像読み込み失敗）';
                }
            });
            im.addTo(layer);
        }

        L.marker(pos, { icon: L.icon({ iconUrl: p.icon, iconSize: [30, 30], iconAnchor: [15, 15] }), interactive: false, zIndexOffset: 1000 }).addTo(layer);
        L.circleMarker(pos, { radius: 23, color: '#ff3030', weight: 4, fill: false, interactive: false }).addTo(layer);
        refreshNearby();

        $('resultDetail').textContent = resultText(p);
        $('areaNote').textContent = areaCandidates(p).length ? '地名は座標範囲からの推定です。' : '該当する地名範囲なし：地域名のみ表示';
        $('applied').textContent = '今回の抽選対象：' + (!s.length || s.length === regions.length ? '全域' : s.join('、')) + '（' + pool.length + '箇所）';
        $('official').href = 'https://act.hoyolab.com/ys/app/interactive-map/index.html?lang=ja-jp#/map/' + p.mapId + '?shown_types=' + p.type + '&center=' + p.y + ',' + p.x + '&zoom=-1.00';
    }

    let applied = regions.slice(), inResult = false;

    function setChecks(values) {
        regions.forEach((c, i) => $('country' + i).checked = values.includes(c));
        update();
    }

    function editor(open) {
        $('settings').hidden = !open;
        $('toggleCountries').setAttribute('aria-expanded', String(open && !inResult));
        $('editCountries').setAttribute('aria-expanded', String(open && inResult));
        $('cancelCountries').hidden = !inResult;
    }

    function run() {
        applied = selected();
        inResult = true;
        $('homeControls').hidden = true;
        for (const id of ['result', 'resultCountries', 'resultControls', 'map', 'mapDetails'])
            $(id).hidden = false;
        editor(false);
        $('resultCountrySummary').replaceChildren(...(applied.length && applied.length !== regions.length ? applied : ['全域']).map(n => {
            const el = document.createElement('span');
            el.textContent = n;
            return el;
        }));
        map.invalidateSize({ pan: false });
        draw();
    }

    $('toggleCountries').onclick = () => editor($('settings').hidden);
    $('editCountries').onclick = () => {
        const open = $('settings').hidden;
        setChecks(applied);
        editor(open);
    };
    $('cancelCountries').onclick = () => {
        setChecks(applied);
        editor(false);
    };
    $('backHome').onclick = () => {
        inResult = false;
        setChecks(applied);
        editor(false);
        $('homeControls').hidden = false;
        for (const id of ['result', 'resultCountries', 'resultControls', 'map', 'mapDetails'])
            $(id).hidden = true;
        status.textContent = '';
        window.scrollTo(0, 0);
        $('start').focus();
    };
    $('start').disabled = false;
    $('draw').disabled = false;
    $('start').onclick = () => run();
    $('draw').onclick = () => run();
}
