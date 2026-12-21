'use strict';
'require baseclass';
'require rpc';
'require view.device-egress.widgets-v57 as widgets';

const tr = widgets.tr;
const read = rpc.declare({ object: 'luci.device-egress', method: 'accessStatus', reject: true });
const save = rpc.declare({ object: 'luci.device-egress', method: 'saveAccess', params: ['listen', 'uplink', 'pause'], reject: true });
const messages = {
    bound: tr('Bindings changed. Reload and review the selection.', '设备绑定已变化，请刷新并重新确认。'),
    scope: tr('Could not apply the scope. Check tunnel status.', '监听范围应用失败，请检查隧道状态。'),
    empty: tr('No eligible LAN interface. Check the interface selection.', '没有符合条件的 LAN 接口，请检查选择。'),
    invalid: tr('The interface list changed. Reload and try again.', '接口列表已变化，请刷新后重试。'),
    busy: tr('Settings are busy or storage is unavailable.', '配置忙或存储不可用。'),
    relay: tr('Could not start the outbound service. Check its status.', '无法应用出站配置，请检查转发服务。'),
    guard: tr('Check HomeProxy and the Kill Switch before retrying.', '请检查 HomeProxy 和防回退开关。')
};
const routerStatus = rpc.declare({ object: 'luci.device-egress', method: 'routerStatus', reject: true });
const preview = rpc.declare({ object: 'luci.device-egress', method: 'previewRouter', params: ['url'], reject: true });
const applyRouter = rpc.declare({ object: 'luci.device-egress', method: 'saveRouter',
    params: ['mode','source','url','name','revision','index','guard'], reject: true });
const probe = rpc.declare({ object: 'luci.device-egress', method: 'routerProbe', reject: true });

function routerCard(state, writable) {
    const option = (value, text) => E('option', { value }, [text]);
    const select = (id, options) => E('select', { id }, options);
    const input = (id, type) => E('input', { id, type, autocomplete:'off', spellcheck:'false' });
    const field = (label, el, help) => E('div', { class:'bft-field' }, [
        E('label', { for:el.id }, [label]), el, ...(help ? [help] : [])
    ]);
    const button = (text, kind='') => E('button', { type:'button', class:'bft-button '+kind }, [text]);
    const mode = select('bft-host-mode', [option('system',tr('System / HomeProxy','系统 / HomeProxy')),option('hy2','BFT Local · HY2')]);
    const source = select('bft-host-source', [option('manual',tr('Node URL','节点 URL')),option('subscription',tr('Subscription link','订阅链接'))]);
    const name = input('bft-host-name','text');
    const url = input('bft-host-url','password');
    const link = input('bft-host-link','password');
    const node = select('bft-host-node',[]);
    const guard = input('bft-host-guard','checkbox');
    const update = button(tr('Update subscription','更新订阅'));
    const saveHost = button(tr('Save and apply','保存并应用'),'bft-button-kind-save');
    const test = button(tr('Test connection','测试连接'));
    const remove = button(tr('Delete saved profile','删除本机配置'),'bft-button-kind-negative');
    const status = E('span',{class:'bft-host-state'});
    const details = E('p',{role:'status'});
    const hint = E('small');
    const tip = E('small');
    const fields = [
        field(tr('Router outbound','本机出站'),mode,E('small',{},[tr('Only router applications use this profile. Device subscriptions stay separate.','此配置仅用于软路由自身，独立于设备订阅。')])),
        field(tr('Source','配置来源'),source),
        field(tr('Node name','节点名称'),name),
        field(tr('Node URL','节点 URL'),url,hint),
        field(tr('Subscription link','订阅链接'),link,tip),
        field(tr('Ordinary HY2 node','普通 HY2 节点'),node,update)
    ];
    const protection = E('label',{class:'bft-host-guard'},[guard,tr('Kill Switch · Block fallback and public IPv6 TCP/UDP','Kill Switch · 禁止回退及公网 IPv6 TCP/UDP')]);
    let pending, busy = false;
    const saved = () => state.nodes.length > 0;
    const manual = () => source.value === 'manual';
    function list() {
        const items = pending ? pending.nodes : (!state.manual && !link.value ? state.nodes : []);
        node.replaceChildren(...items.map((item,i) => option(String(i),item.label+' · '+item.endpoint)));
        node.selectedIndex = pending ? (items.length === 1 ? 0 : -1) : items.length ? Number(state.index) : -1;
    }
    function reset() {
        pending=null;
        mode.value=state.mode;
        source.value=state.manual?'manual':'subscription';
        url.value=link.value='';
        name.value=state.manual ? state.label || '' : '';
        guard.checked=state.guard !== '0';
        status.dataset.state=state.state;
        status.textContent=state.mode==='system' ? tr('System','系统接管')+(saved()?tr(' · Saved · ',' · 已保留 · ')+state.label:'') :
            (state.state==='running'?tr('Running','运行中'):tr('Stopped','未运行'))+' · '+state.label;
        hint.textContent=saved() && state.manual ? tr('Saved. Leave blank to keep it.','已保存，留空沿用原节点。') : tr('Paste a hy2:// or hysteria2:// link.','支持 hy2:// 或 hysteria2:// 链接。');
        tip.textContent=saved() && !state.manual ? tr('Leave blank to refresh the saved link.','留空即可更新已保存的订阅。') : tr('Use HTTPS and update to load nodes.','填写 HTTPS 链接，点击更新订阅获取节点。');
        list();
    }
    function refresh() {
        const on=mode.value==='hy2';
        fields.forEach((f,i)=>{ f.hidden=i>0 && (!on || (i>1 && (i<4)!==manual())); });
        protection.hidden=!on;
        remove.hidden=on || state.mode!=='system' || !saved();
        const changed=state.mode!==mode.value || manual()!==state.manual ||
            (manual() ? url.value || name.value!==state.label : pending || link.value || node.value!==String(state.index));
        test.hidden=!on || state.mode!=='hy2' || !!changed;
        for (const el of [mode,source,name,url,link,node,guard,update,test,saveHost,remove])
            el.disabled=busy || !writable;
        update.disabled ||= !link.value.trim() && (state.manual || !saved());
        saveHost.disabled ||= !changed && state.state==='running' && guard.checked===(state.guard==='1');
        saveHost.disabled ||= on ? (manual() ? !url.value.trim() && (!saved() || !state.manual) : node.selectedIndex<0) : state.mode==='system';
    }
    for (const el of [mode,source,name,url,link,node,guard]) {
        el.addEventListener(el.type==='password' || el.type==='text'?'input':'change',()=>{
            if (el===link) { pending=null; list(); }
            details.textContent='';
            refresh();
        });
    }
    const errors={
        node:tr('Check the URL, TLS settings and account. A device tunnel cannot be reused.','请检查链接、证书校验和账号，设备隧道专用节点不可复用。'),
        module:tr('Requires cgroup v2 and kmod-nft-socket.','需要 cgroup v2 和 kmod-nft-socket。'),
        conflict:tr('Tunnel or routing conflict.','隧道或路由冲突。'),
        restored:tr('Connection failed. Previous settings restored.','连接失败，已恢复原配置。'),
        url:tr('Enter a valid HTTPS URL.','请填写有效的 HTTPS 链接。'),
        download:tr('Download failed. Existing settings kept.','下载失败，原配置保留。'),
        empty:tr('No supported HY2 nodes found.','没有可用的 HY2 节点。'),
        unreachable:tr('Check DNS and the current node.','请检查 DNS 和当前节点。')
    };
    async function run(action) {
        if (busy || !writable) return;
        busy=true;
        refresh();
        try {
            const del=action===remove;
            if (del && !await widgets.confirmAction(tr('Delete this profile?','删除本机配置？'),tr('The saved link and credentials will be removed.','已保存的本机链接与凭据将被删除。'),tr('Delete','删除'),true)) return;
            const on=mode.value==='hy2';
            if (action===saveHost && (!on || !guard.checked) && !await widgets.confirmAction(tr('Allow system routing?','允许系统路由？'),tr('The router may connect directly to WAN.','软路由自身可能直连 WAN。'),tr('Continue','继续'),true)) return;
            details.classList.remove('bft-host-error');
            details.textContent=tr('Working…','处理中…');
            const r=action===update ? await preview(link.value.trim()) : action===test ? await probe() :
                await applyRouter(del?'delete':mode.value,manual()?'manual':pending?'preview':'subscription',
                    on && manual()?url.value.trim():'',name.value.trim(),pending?.revision || state.revision,
                    manual()?'0':node.value,guard.checked?'1':'0');
            if (r.result!=='ok') {
                details.classList.add('bft-host-error');
                details.textContent=errors[r.message] || tr('Check service status and reload.','请检查服务状态并刷新。');
            } else if (action===update) {
                pending=r;
                list();
                details.textContent=tr('Review the nodes and save to apply.','节点已加载，选择后保存才会生效。');
            } else {
                state=await routerStatus();
                reset();
                details.textContent=action===test ? tr('Exit IPv4 · ','出口 IPv4 · ')+r.message :
                    del?tr('Profile deleted.','配置已删除。'):tr('Settings applied.','已应用。');
            }
        } catch (_) { details.textContent=tr('Request interrupted. Refresh to check.','请求中断，请刷新确认。'); }
        finally { busy=false; refresh(); }
    }
    for (const action of [update,test,saveHost,remove]) action.addEventListener('click',()=>run(action));
    reset();
    refresh();
    return E('section',{class:'bft-card bft-rulesets bft-access bft-host'},[
        E('div',{class:'bft-host-title'},[E('h3',{},[tr('Router traffic','本机流量')]),status]),
        E('div',{class:'bft-ruleset-fields'},fields),protection,details,
        ...(writable?[E('div',{class:'bft-actions bft-ruleset-actions'},[remove,test,saveHost])]:[])
    ]);
}

return baseclass.extend({
    load: () => Promise.all([read(), routerStatus()]),
    render([data, host]) {
        const writable = L.hasViewPermission();
        const option = (value, text) => E('option', { value }, [text]);
        const mode = E('select', { id: 'bft-scope' }, [
            option('all', tr('All LAN interfaces', '全部 LAN 接口')),
            option('manual', tr('Selected interfaces', '指定接口'))
        ]);
        const uplink = E('select', { id: 'bft-bind' }, [
            option('', tr('Automatic', '自动选择')),
            ...data.uplinks.map(n => option(n, n))
        ]);
        if (data.uplink && !data.uplinks.includes(data.uplink))
            uplink.append(option(data.uplink, data.uplink + tr(' · offline', ' · 离线')));
        uplink.value = data.uplink;
        mode.value = data.listen === 'all' ? data.listen : 'manual';
        const selected = mode.value === 'manual' ? data.listen.split(' ') : data.effective;
        const cards = data.available.map(n => {
            const box = E('input', { type: 'checkbox', value: n });
            box.checked = selected.includes(n);
            return E('label', { class: 'bft-interface' }, [box, E('span', { class: 'bft-interface-name' }, [n])]);
        });
        const list = E('div', { class: 'bft-interface-list' }, cards.length ? cards :
            [E('small', {}, [tr('No connected LAN interfaces found.', '未发现已连接的 LAN 接口。')])]);
        const current = E('p', { role: 'status' });
        const summary = () => {
            current.textContent = tr('Active scope · ', '当前监听 · ') + (data.effective.join(', ') || tr('None', '无'));
        };
        const submit = E('button', { type: 'button', class: 'bft-button bft-button-kind-save' }, [tr('Save and apply', '保存并应用')]);
        const value = () => mode.value === 'manual'
            ? [...list.querySelectorAll('input:checked')].map(i => i.value).join(' ') : mode.value;
        let busy = false;
        const refresh = () => {
            list.hidden = mode.value !== 'manual';
            for (const input of [mode, uplink, ...list.querySelectorAll('input')]) input.disabled = !writable || busy;
            submit.disabled = !writable || busy || !value() ||
                (value() === data.listen && uplink.value === data.uplink && data.guard !== 'degraded');
            submit.textContent = busy ? tr('Applying…', '应用中…') : tr('Save and apply', '保存并应用');
        };
        for (const el of [mode, list, uplink]) el.addEventListener('change', refresh);
        submit.addEventListener('click', async () => {
            if (busy || !writable || !value()) return;
            busy = true;
            refresh();
            try {
                const selectedLAN = value().split(' ');
                const excluded = n => value() !== 'all' && !selectedLAN.includes(n);
                const paused = (data.managed || []).filter(item => excluded(item.lan));
                const removed = [...new Set([...data.effective.filter(excluded), ...paused.map(item => item.lan)])];
                if (removed.length && !await widgets.confirmAction(
                    tr('Stop managing ', '停止接管 ') + removed.join(', ') + '？',
                    tr('Bindings to pause: ', '即将暂停的绑定数量为 ') + paused.length +
                    tr('. Devices on these interfaces will follow other router policies and may use WAN directly. Selecting the interfaces again restores their bindings.',
                       '。移出接口的所有设备将按其他路由规则联网，可能直连 WAN。重新选中接口后自动恢复原绑定。'),
                    tr('Confirm change', '确认切换'), true)) return;
                if (!current.isConnected) return;
                const r = await save(value(), uplink.value, paused.map(item => item.ip).join(' '));
                if (r.result !== 'ok') {
                    widgets.notify(messages[r.message] || messages.invalid, 'error');
                    return;
                }
                data = await read();
                summary();
                widgets.notify(tr('Access settings applied.', '访问控制已应用。'), 'success');
            } catch (_) {
                widgets.notify(tr('Could not confirm the result. Reload to check.', '未能确认应用结果，请刷新查看。'), 'error');
            } finally { busy = false; refresh(); }
        });
        summary();
        refresh();
        const scope = E('section', { class: 'bft-card bft-rulesets bft-access' }, [
            E('h3', {}, [tr('Access control', '访问控制')]), current,
            E('div', { class: 'bft-ruleset-fields' }, [
                E('div', { class: 'bft-field' }, [
                    E('label', { for: mode.id }, [tr('Listen interfaces', '监听接口')]), mode, list,
                    E('small', {}, [tr('Controls device discovery and the Kill Switch. All LAN interfaces are selected by default. BFT blocks IPv6 forwarding on bound devices.', '控制设备发现和防回退范围。默认监听全部 LAN 接口。BFT 仅承载 IPv4，接管设备的 IPv6 转发将被阻止。')])
                ]),
                E('div', { class: 'bft-field' }, [
                    E('label', { for: uplink.id }, [tr('Bind interface', '绑定接口')]), uplink,
                    E('small', {}, [tr('Outbound interface for Local → Relay. Changing it briefly reconnects active routes.', '指定 Local → Relay 的出站网卡。更改后，运行中的线路将短暂重连。')])
                ])
            ]),
            ...(writable ? [E('div', { class: 'bft-actions bft-ruleset-actions' }, [submit])] : [])
        ]);
        return E('div', { class: 'bft-access-stack' }, [scope, routerCard(host, writable)]);
    }
});
