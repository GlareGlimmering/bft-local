# Shared LAN selection for rpcd, policy routing and the HP guard.
valid_lan_name() {
    case "$1" in
        ''|lo|.|..|wan|wan[0-9]*|ppp*|tun*|tap*|singtun*|wg*|br-wg|*[!a-zA-Z0-9_.-]*) return 1 ;;
    esac
    [ "${#1}" -le 15 ]
}

access_file=/etc/device-egress/access.conf

listen_scope() {
    if [ -f "$access_file" ]; then sed -n '1p' "$access_file"
    else echo all; fi
}

bound_interface() {
    if [ -f "$access_file" ]; then sed -n '2p' "$access_file"; fi
}

uplink_devices() {
    { fw4 zone wan 2>/dev/null || :
      ip -4 route show default table main | awk '{for(i=1;i<NF;i++) if($i=="dev") print $(i+1)}'
      ubus call network.interface.wan status 2>/dev/null | jsonfilter -e '@.l3_device' 2>/dev/null || :
    } | tr ' ' '\n' | awk '/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/ && !/^(lo$|wg|singtun|tun|tap)/' | sort -u
}

lan_devices() (
    set -f
    local selected blocked candidates nic
    selected=${1:-$(listen_scope)}
    case "$selected" in
        all) selected= ;;
        '') return 1 ;;
    esac
    blocked=$(uplink_devices | tr '\n' ' ')
    candidates=$(ip -4 route show table main proto kernel scope link |
        awk '$2=="dev" && $1 ~ /\// {print $3}' | sort -u)
    for nic in $candidates; do
        valid_lan_name "$nic" || continue
        case " $blocked " in *" $nic "*) continue ;; esac
        if [ -n "$selected" ]; then
            case " $selected " in *" $nic "*) ;; *) continue ;; esac
        fi
        [ "$(cat /sys/class/net/"$nic"/type 2>/dev/null)" = 1 ] || continue
        printf '%s\n' "$nic"
    done
)

lan_for_ip() {
    local nic
    nic=$(ip -4 route get "$1" 2>/dev/null | awk -v ip="$1" 'NR==1 && $1==ip && $2=="dev" {print $3}')
    [ -n "$nic" ] && printf '%s\n' "$2" | grep -Fxq -e "$nic" || return 1
    printf '%s\n' "$nic"
}

# Saved devices must be removable even when the interface is down.
# The previous on-disk format only ever supported br-lan.
saved_lan() {
    local nic
    [ -r "$2" ] || return 1
    nic=$(awk -v ip="$1" '
        $2=="device-egress-lan" && $3==ip {print $4; exit}
        $2=="device-egress-binding" && $3==ip {print "br-lan"; exit}
        $1=="define" && $2=="de_ip" && $4==ip {print "br-lan"; exit}
    ' "$2")
    valid_lan_name "$nic" || return 1
    printf '%s\n' "$nic"
}

binding_paused() {
    [ -f /etc/nftables.d/86-device-egress-shared.nft ] &&
        grep -Fq "# device-egress-paused $1 " /etc/nftables.d/86-device-egress-shared.nft
}
scope_includes() {
    [ "$1" = all ] || case " $1 " in *" $2 "*) true ;; *) false ;; esac
}

# Directly attached LAN networks only. Never treat an upstream RFC1918
# subnet as an internal destination just because the address is private.
lan_paths() {
    local nic
    for nic in $(lan_devices all); do
        ip -4 route show table main proto kernel scope link dev "$nic" |
            awk -v nic="$nic" '$1 ~ /^[0-9.]+\/[0-9]+$/ { print nic "=" $1 }'
    done | sort -u
}

flow_enabled() {
    local opt
    for opt in flow_offloading flow_offloading_hw; do
        case "$(uci -q get "firewall.@defaults[0].$opt" || :)" in 1|on|yes|true) return 0;; esac
    done
    nft list table inet fw4 2>/dev/null | grep -Eq "flowtable |flow add @"
}

lan_revision() {
    { listen_scope; lan_paths; } | sha256sum | cut -d' ' -f1
}
