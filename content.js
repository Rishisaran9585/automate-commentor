!function(e) {
    function t(t) {
        for (var n, l, r = t[0], i = t[1], c = t[2], p = 0, d = []; p < r.length; p++)
            l = r[p],
            Object.prototype.hasOwnProperty.call(s, l) && s[l] && d.push(s[l][0]),
            s[l] = 0;
        for (n in i)
            Object.prototype.hasOwnProperty.call(i, n) && (e[n] = i[n]);
        for (u && u(t); d.length; )
            d.shift()();
        return a.push.apply(a, c || []),
        o()
    }
    function o() {
        for (var e, t = 0; t < a.length; t++) {
            for (var o = a[t], n = !0, r = 1; r < o.length; r++) {
                var i = o[r];
                0 !== s[i] && (n = !1)
            }
            n && (a.splice(t--, 1),
            e = l(l.s = o[0]))
        }
        return e
    }
    var n = {}
      , s = {
        7: 0
    }
      , a = [];
    function l(t) {
        if (n[t])
            return n[t].exports;
        var o = n[t] = {
            i: t,
            l: !1,
            exports: {}
        };
        return e[t].call(o.exports, o, o.exports, l),
        o.l = !0,
        o.exports
    }
    l.m = e,
    l.c = n,
    l.d = function(e, t, o) {
        l.o(e, t) || Object.defineProperty(e, t, {
            enumerable: !0,
            get: o
        })
    }
    ,
    l.r = function(e) {
        "undefined" != typeof Symbol && Symbol.toStringTag && Object.defineProperty(e, Symbol.toStringTag, {
            value: "Module"
        }),
        Object.defineProperty(e, "__esModule", {
            value: !0
        })
    }
    ,
    l.t = function(e, t) {
        if (1 & t && (e = l(e)),
        8 & t)
            return e;
        if (4 & t && "object" == typeof e && e && e.__esModule)
            return e;
        var o = Object.create(null);
        if (l.r(o),
        Object.defineProperty(o, "default", {
            enumerable: !0,
            value: e
        }),
        2 & t && "string" != typeof e)
            for (var n in e)
                l.d(o, n, function(t) {
                    return e[t]
                }
                .bind(null, n));
        return o
    }
    ,
    l.n = function(e) {
        var t = e && e.__esModule ? function() {
            return e.default
        }
        : function() {
            return e
        }
        ;
        return l.d(t, "a", t),
        t
    }
    ,
    l.o = function(e, t) {
        return Object.prototype.hasOwnProperty.call(e, t)
    }
    ,
    l.p = "";
    var r = window.webpackJsonp = window.webpackJsonp || []
      , i = r.push.bind(r);
    r.push = t,
    r = r.slice();
    for (var c = 0; c < r.length; c++)
        t(r[c]);
    var u = i;
    a.push([19, 0]),
    o()
}({
    19: function(e, t, o) {
        o(20),
        o(33),
        e.exports = o(34)
    },
    20: function(e, t, o) {
        const n = jQuery = o(0)
          , s = o(2)
          , {param: a} = o(0)
          , {isReturnStatement: l} = o(21)
          , r = o(1)
          , {generalPPStorage: c} = o(3);
        let u, p, d, g, m = 0, h = 0, f = "", y = "", v = 0, x = 0, w = "", b = {}, C = null, _ = [];
        document.getElementsByClassName("_54k8 _52jg _56bs _26vk _56bu"),
        new URL(window.location);
        var k = chrome.runtime.connect({
            name: "Popup-Background"
        });
        let A = {
            facebook: /^(http|https):\/\/(www.)*(facebook)(\.com)/,
            groups: /^(http|https):\/\/(www.)*(facebook)(\.com)\/groups/
        };
        console.log("regexPages :::::::::::::::::::::::::::::::::::;;:", A);
        let I = {};
        function M(e) {
            switch (e.action) {
            case "openSettings":
                !function(e) {
                    B(e),
                    T(document.body, (function() {
                        B(e)
                    }
                    ))
                }(e)
            }
            return !0
        }
        function D() {
            if (post_count = n('div[aria-label="Actions for this post"]').parent().length,
            !post_count)
                return m = 0,
                void setTimeout(D, 500);
            post_count > m && (MenuItemInterval = setInterval((function() {
                w = n('div[aria-label="Actions for this post"]').parent();
                var e = 0;
                n.each(w, (function() {
                    n(this).attr("data-postposition", e),
                    e++
                }
                )),
                w.children().eq(0).length && (clearInterval(MenuItemInterval),
                function(e) {
                    console.log("fist funvtion work"),
                    e.click((function(e) {
                        e.preventDefault();
                        const t = n(this).parent().parent().parent().parent().parent().parent().parent().parent().parent();
                        try { window.__pppMenuPostEl = t[0] || null; } catch (err) {}
                        console.log("postObjElArr : ", t),
                        v && clearInterval(v),
                        v = setInterval((function() {
                            if (f = n('div[role="menu"][class="x1n2onr6 xcxhlts xe5xk9h"]'),
                            console.log("popUpmenuBox :: ", f),
                            0 === f.length && (f = n('div[role="menu"][class="x1n2onr6 xcxhlts"]')),
                            console.log("popUpmenuBox :: ", f),
                            y = n(f.children().children().children().children().children().children().eq(0)),
                            console.log("PopupMenuBox_children :: ", y),
                            y.children().eq(0).length) {
                                clearInterval(v);
                                const e = t[0];
                                console.log("postBodyEl : ", e),
                                function(e, t) {
                                    var o;
                                    Array.prototype.forEach.call(t, (e, t) => {
                                        n(e).hasClass("postProfits") && (o = !0)
                                    }
                                    );
                                    var s = !1;
                                    if (Array.prototype.forEach.call(t, e => {
                                        n(e)[0].textContent.toLowerCase().trim() === "why am i seeing this ad?".toLowerCase().trim() && (s = !0)
                                    }
                                    ),
                                    !t.length)
                                        return;
                                    if (o && s)
                                        return void clearInterval(v);
                                    if (f && !o && !s) {
                                        chrome.storage.local.get(["userFBData"], (function(e) {
                                            console.log("obj : ", e),
                                            function(e) {
                                                for (var t in e)
                                                    if (e.hasOwnProperty(t))
                                                        return !1;
                                                return !0
                                            }(e) && (window.location.href = "https://www.facebook.com/profile.php")
                                        }
                                        ));
                                        var a = new DOMParser;
                                        const t = `<div class="postProfits x1i10hfl xjbqb8w x6umtig x1b1mbwd xaqea5y xav7gou xe8uvvx x1hl2dhg xggy1nq x1o1ewxj x3x9cwd x1e5q0jg x13rtm0m x87ps6o x1lku1pv x1a2a7pz xjyslct x9f619 x1ypdohk x78zum5 x1q0g3np x2lah0s x1w4qvff x13mpval xdj266r xat24cr x1n2onr6 x16tdsg8 x1ja2u2z x6s0dn4 x1y1aw1k x1sxyh0 xwib8y2 xurb0ha" role="menuitem" tabindex="-1">\n                        <div class="x6s0dn4 xoi2r2e x78zum5 xl56j7k xq8finb">\n                          <img  src="${chrome.runtime.getURL(r.logo.large_icon)}" alt="" height="20" width="20">\n                        </div>\n                        <div class="x6s0dn4 x78zum5 x1q0g3np x1iyjqo2 x1qughib xeuugli">\n                            <div class="x78zum5 xdt5ytf xz62fqu x16ldp7u">\n                                <div class="xu06os2 x1ok221b">\n                                    <span class="x193iq5w xeuugli x13faqbe x1vvkbs x10flsy6 x1lliihq x1s928wv xhkezso x1gmr53x x1cpjm7i x1fgarty x1943h6x x4zkp8e x41vudc x6prxxf xvq8zen xk50ysn xzsf02u x1yc453h" dir="auto">\n                                        ${r.appName}\n                                    </span>\n                                </div>\n                                <div class="xu06os2 x1ok221b">\n                                    <span class="x193iq5w xeuugli x13faqbe x1vvkbs x10flsy6 x1lliihq x1s928wv xhkezso x1gmr53x x1cpjm7i x1fgarty x1943h6x x1tu3fi x3x7a5m x1pg5gke xvq8zen xo1l8bm xi81zsa x1yc453h" dir="auto">\n                                    Save this post and reply comments for the same.\n                                    </span>\n                                </div>\n                            </div>\n                        </div>\n                        <div class="x1o1ewxj x3x9cwd x1e5q0jg x13rtm0m x1ey2m1c xds687c xg01cxk x47corl x10l6tqk x17qophe x13vifvy x1ebt8du x19991ni x1dhq9h" data-visualcompletion="ignore">\n                        </div>\n                      </div>`;
                                        var l = a.parseFromString(t, "text/html");
                                        y[0].prepend(l.body.firstChild),
                                        n(".postProfits").click((function() {
                                            console.log("use pp is clicked.", e);
                                            const t = n(n(e).find(".xu06os2.x1ok221b")[1]).find('a[role="link"]');
                                            console.log("allUrlsOfPsts ::::::::::::::: ", t),
                                            t[0].dispatchEvent(new FocusEvent("focusin",{
                                                view: window,
                                                bubbles: !0,
                                                cancelable: !0
                                            })),
                                            setTimeout((function() {
                                                var o = n(t[t.length - 1]).attr("href")
                                                  , s = new DOMParser;
                                                n("#customMessage_pp") && n("#customMessage_pp").remove();
                                                var a = s.parseFromString('<div class="customMessage" id="customMessage_pp">\n\t\t\t\t\t<div class="ccm">\n\t\t\t\t\t<div class="msgBody">\n\t\t\t\t\t\t<button class="cross"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAYEAQAAAAa7ikwAAAABGdBTUEAALGPC/xhBQAAACBjSFJNAAB6JgAAgIQAAPoAAACA6AAAdTAAAOpgAAA6mAAAF3CculE8AAAAAmJLR0QAAKqNIzIAAAAJcEhZcwAAAGAAAABgAPBrQs8AAAAHdElNRQflAxMPEwYMgQGqAAACEUlEQVRIx6WUz0sbQRTHv5vJLg1IS/dmjjkYNYhYC/Yg9bDjqSCK2YUaQVC89dhLRAoFr/4D8WRg1SRWd9NKzo3eWvCk9FB6Kgo9bKhbrbHG6WklTfbXbN/xMXw+82bee5h8vrKiHFoWTRcKEywex3/GBIvHabpQUA4tS3mfzws0b9v41NMDADgrl/+c5HIfhdvbqHAxo+tIahoA4I1tx9gjw7g/kdQ0MaPrUSrpggNgI4YRkz8vLWG1Q/Jte3v0iSiGhasqIeLk5mY7HDu1mjSyvExOT1ut0V/7+9evh4ZQ7+8HAHwYHEwUBwYeHxnG+fndXRC80SgWgbm5drj4bGam9rXZJAAQVRIEBwDi5HklYeD/CHgkYeFdgjCS8XFBCAsHAMHz87KSZOmVivBiauo+eVYuO53mpNhBtSrnVLWye3PjxvEUOJLGq1IJa9PTrgd8bu75RIHPxQEHgBiCQmi1sHZ11ZX/eXn546H/jARW4NotToQcRs8/cN0tB9UqAHR+vN+CdH0iz92S0TQ5p6o8u4u4wf36nHfiCQ/cSfFICC+cV0KiwHkkJCo8rIQk6xsb2F1YaG9FeXF21jxy3y1+kt/vhoeFrXTakTxY7e0Fzds2pYxRypjSNE01K0lhwZ2hZiVJaZqmw6P1iwuSMhIJHI+N4WWpJL+dn/faimErefplb+96MZWC1dfHvq+v/wUrFeW4HTULagAAACV0RVh0ZGF0ZTpjcmVhdGUAMjAyMS0wMy0xOVQxNToxOTowNiswMDowMDxU0lMAAAAldEVYdGRhdGU6bW9kaWZ5ADIwMjEtMDMtMTlUMTU6MTk6MDYrMDA6MDBNCWrvAAAAAElFTkSuQmCC"></button>\n\t\t\t\t\t\t<h3>\n\t\t\t\t\t\tIf you want to clone previous settings please click on clone otherwise Create New.\n\t\t\t\t\t\t</h3>\n\t\t\t\t\t\t<div class="confirmAction">\n\t\t\t\t\t\t<button id="notyCus">\n\t\t\t\t\t\t\tCreate New\n\t\t\t\t\t\t</button>\n\t\t\t\t\t\t<button id="notyClo">\n\t\t\t\t\t\tClone\n\t\t\t\t\t\t</button>\n\t\t\t\t\t\t</div>\n\t\t\t\t\t\t<div class="cloneDropdown">\n\t\t\t\t\t\t\t<select id="cloneId">\n\t\t\t\t\t\t\t\t<option selected>\n\t\t\t\t\t\t\t\t\tSelect one settings\n\t\t\t\t\t\t\t\t</option>\n\t\t\t\t\t\t\t</select>\n\t\t\t\t\t\t</div>\n\t\t\t\t\t</div>\n\t\t\t\t\t</div>\n\t\t\t\t</div>', "text/html");
                                                n("body").prepend(a.body.firstChild),
                                                n(".customMessage").hasClass("noty") && n(".customMessage").removeClass("noty"),
                                                n(".cloneDropdown").hasClass("noty") && n(".cloneDropdown").removeClass("noty"),
                                                n(".customMessage").addClass("noty"),
                                                n(".cross").click((function() {
                                                    n("#customMessage_pp").remove()
                                                }
                                                )),
                                                n("#notyCus").click((function() {
                                                    j(o, e, null)
                                                }
                                                )),
                                                n("#notyClo").click((function() {
                                                    j(o, e, "clone")
                                                }
                                                )),
                                                parseInt(g),
                                                n("#notyGen").remove()
                                            }
                                            ), 500)
                                        }
                                        ))
                                    }
                                }(e, y.children())
                            }
                        }
                        ), 500)
                    }
                    ))
                }(w))
            }
            ), 500),
            m = post_count)
        }
        function j(e, t, o=null, s=null) {
            const l = n(t).find('div[class="nqmvxvec j83agx80 jnigpg78 cxgpxx05 dflh9lhu sj5x9vvc scb9dxdr odw8uiq3"]')
              , i = n(l[0]).attr("data-postposition")
              , u = window.location.href.replace("www", "m")
              , p = n(t).find(".bp9cbjyn.g5ia77u1.jk6sbkaj.kdgqqoy6.ihh4hy1g.qttc61fc.rt8b4zig.n8ej3o3l.agehan2d.sk4xxmp2.rq0escxv.m9osqain.nhd2j8a9.j83agx80.e5jp0pri.lrazzd5p.k7cz35w2.taijpn5t.jb3vyjys.dflh9lhu.qt6c0cv9.scb9dxdr.l9j0dhe7.esuyzwwr.o1og9b39.gfay22hk.p8dawk7l");
            var d;
            p.length > 0 ? P(e, p, u, i, o) : o ? (n(".cloneDropdown").addClass("noty"),
            chrome.storage.local.get(["settings"], (function(t) {
                if (null != t.settings && null != t.settings) {
                    let o = t.settings;
                    o.length ? o.forEach((function(t, o) {
                        n("#cloneId").append(n("<option></option>").val(o).text(t.card_title).attr("id", o)),
                        n("#cloneId").change((function() {
                            o == n(this).val() && chrome.storage.local.get(["userFBData"], (function(t) {
                                const s = "settings.html?user=" + t.userFBData.username + "&post_id=" + e + "&clone=true&postId=" + o;
                                console.log("settingsUrl", s),
                                n("#customMessage_pp").remove(),
                                n(".customMessage").removeClass("noty"),
                                window.open(chrome.runtime.getURL(s))
                            }
                            ))
                        }
                        ))
                    }
                    )) : n("#cloneId").html("<option>Nothing is there to clone</option>").attr("disabled", "disabled")
                }
            }
            ))) : setTimeout((function() {
                chrome.storage.local.get(["userFBData"], (function(t) {
                    if (s) {
                        var o = "https://www.facebook.com/" + e;
                        console.log("post_url", o),
                        chrome.storage.local.get(["general_post_urls"], (function(e) {
                            _ = void 0 !== e.general_post_urls && null !== e.general_post_urls && "undefined" !== e.general_post_urls ? e.general_post_urls : [],
                            setTimeout((async function() {
                                if (_.length && _) {
                                    n(".settings_page_overlay > span").html(`<div class="loadDots_settings"><span style=" top: -10px; position: relative; "></span><span></span><span></span></div><br>We are almost there. Saving Post URL in General + ${r.appName} ... <br>Please don't close the page`);
                                    const e = [..._.filter(e => e !== o), o];
                                    r.appBaseBackendUrl && await c(e),
                                    chrome.storage.local.set({
                                        general_post_urls: e
                                    }, (function() {
                                        setTimeout((function() {
                                            1 == confirm("The Post Urls are saved in general Post Profits.") && k.postMessage({
                                                action: "closeSettings",
                                                tabId: a.tabId
                                            })
                                        }
                                        ), 1e4)
                                    }
                                    ))
                                } else
                                    _.push(o),
                                    chrome.storage.local.set({
                                        general_post_urls: _
                                    }),
                                    r.appBaseBackendUrl && await c(_)
                            }
                            ), 1e3)
                        }
                        )),
                        b = {
                            action: "openSettings",
                            mAccountUrl: u,
                            postData: {
                                postposition: i,
                                user: t.userFBData.username,
                                general: s
                            }
                        }
                    } else
                        b = {
                            action: "openSettings",
                            mAccountUrl: u,
                            postData: {
                                postposition: i,
                                user: t.userFBData.username
                            }
                        },
                        d = "settings.html?user=" + t.userFBData.username + "&post_id=" + e;
                    console.log("settingsUrl", d),
                    n("#customMessage_pp").remove(),
                    n(".customMessage").removeClass("noty"),
                    window.open(chrome.runtime.getURL(d))
                }
                ))
            }
            ), 500)
        }
        function P(e, t, o, s, a) {
            n(t[0]).click();
            let l = ["User"];
            x && clearInterval(x),
            chrome.storage.local.get(["userFBData"], (function(t) {
                x = setInterval((function() {
                    let c = n(".tojvnm2t.a6sixzi8.k5wvi7nf.q3lfd5jv.pk4s997a.bipmatt0.cebpdrjk.qowsmv63.owwhemhu.dp1hu0rb.dhp61c6y.l9j0dhe7.iyyx5f41.a8s20v7p")
                      , u = n(c[c.length - 2])[0];
                    var p = n(u).find('div[class="oajrlxb2 g5ia77u1 qu0x051f esr5mh6w e9989ue4 r7d6kgcz rq0escxv nhd2j8a9 j83agx80 p7hjln8o kvgmc6g5 oi9244e8 oygrvhab h676nmdw cxgpxx05 dflh9lhu sj5x9vvc scb9dxdr i1ao9s8h esuyzwwr f1sip0of lzcic4wl l9j0dhe7 abiwlrkh p8dawk7l bp9cbjyn dwo3fsh8 btwxx1t3 pfnyh3mw du4w35lb"]');
                    if (p.length,
                    p.length) {
                        for (clearInterval(x),
                        i = 0; i < p.length; i++)
                            p[i].textContent !== decodeURI(t.userFBData.username) && p[i].textContent !== "Use " + r.appName && l.push(p[i].textContent);
                        a ? (n(".cloneDropdown").addClass("noty"),
                        chrome.storage.local.get(["settings"], (function(t) {
                            if (null != t.settings && null != t.settings) {
                                let a = t.settings;
                                a.length ? a.forEach((function(t, a) {
                                    n("#cloneId").append(n("<option></option>").val(a).text(t.card_title).attr("id", a)),
                                    n("#cloneId").change((function() {
                                        a == n(this).val() && setTimeout((function() {
                                            chrome.storage.local.get(["userFBData"], (function(t) {
                                                b = {
                                                    action: "openSettings",
                                                    mAccountUrl: o,
                                                    postData: {
                                                        postposition: s,
                                                        user: t.userFBData.username,
                                                        pageName: l,
                                                        clone: "clone",
                                                        id: a
                                                    }
                                                },
                                                d = "settings.html?user=" + t.userFBData.username + "&post_id=" + e + "&pages=" + l + "&clone=true&postId=" + a,
                                                console.log("settingsUrl", d),
                                                n("#customMessage_pp").remove(),
                                                n(".customMessage").removeClass("noty"),
                                                window.open(chrome.runtime.getURL(d))
                                            }
                                            ))
                                        }
                                        ), 500)
                                    }
                                    ))
                                }
                                )) : n("#cloneId").html("<option>Nothing is there to clone</option>").attr("disabled", "disabled")
                            }
                        }
                        ))) : setTimeout((function() {
                            b = {
                                action: "openSettings",
                                mAccountUrl: o,
                                postData: {
                                    postposition: s,
                                    user: t.userFBData.username,
                                    pageName: l
                                }
                            },
                            d = "settings.html?user=" + t.userFBData.username + "&post_id=" + e + "&pages=" + l,
                            console.log("settingsUrl ::: ", d),
                            n("#customMessage_pp").remove(),
                            n(".customMessage").removeClass("noty"),
                            window.open(chrome.runtime.getURL(d))
                        }
                        ), 500)
                    }
                }
                ), 500)
            }
            ))
        }
        function T(e, t) {
            var o, n = e.clientHeight;
            !function s() {
                o = e.clientHeight,
                n != o && t(),
                n = o,
                e.onElementHeightChangeTimer && clearTimeout(e.onElementHeightChangeTimer),
                e.onElementHeightChangeTimer = setTimeout(s, 200)
            }()
        }
        function B(e) {
            n("body").append('<div class="settings_page_overlay"><span></span></div>'),
            n(".settings_page_overlay").css("display", "block"),
            n(".settings_page_overlay > span").html('<div class="loadDots_settings"><span style=" top: -10px; position: relative; "></span><span></span><span></span></div><br>We are almost there. Opening settings page of ' + r.appName + "... <br>Please don't close the page");
            let t = n("._4s19.sec").length;
            if (!t)
                return h = 0,
                null != n("._u2f") && (S(n("._u2f")),
                null != n("._2ph_")[0] && (S(n("._2ph_")[0]),
                n("._4ake").length && (S(n("._4ake")[0]),
                n("._fuo").length && S(n("._fuo")[0])))),
                void setTimeout((function() {
                    n("._u2f") || n("._2ph_")[0] || n("._4ake") || n("._fuo")[0] || B(e)
                }
                ), 2e3);
            t > h && (MenuItemInterval = setInterval((function() {
                let t = n('div[data-sigil^="story-div story-popup-metadata"]');
                0 == t.length && (t = n('article[data-sigil^="story-div story-popup-metadata"]'));
                var o = 0;
                if (n.each(t, (function() {
                    n(this).attr("data-postposition", o),
                    o++;
                    let t = n(this).attr("data-postposition");
                    t == e.postData.postposition ? (u = n(this).attr("data-store"),
                    C = JSON.parse(u).feedback_target) : t != e.postData.postposition && (p = n(this))
                }
                )),
                null != C)
                    if (e.postData.general) {
                        var s = "https://www.facebook.com/" + C;
                        console.log("post_url", s),
                        chrome.storage.local.get(["general_post_urls"], (function(t) {
                            _ = void 0 !== t.general_post_urls && null !== t.general_post_urls && "undefined" !== t.general_post_urls ? t.general_post_urls : [],
                            setTimeout((async function() {
                                if (_.length && _) {
                                    n(".settings_page_overlay > span").html(`<div class="loadDots_settings"><span style=" top: -10px; position: relative; "></span><span></span><span></span></div><br>We are almost there. Saving Post URL in General ${r.appName}... <br>Please don't close the page`);
                                    const t = [..._.filter(e => e !== s), s];
                                    r.appBaseBackendUrl && await c(t),
                                    chrome.storage.local.set({
                                        general_post_urls: t
                                    }, (function() {
                                        setTimeout((function() {
                                            1 == confirm("The Post Urls are saved in general Post Profits.") && k.postMessage({
                                                action: "closeSettings",
                                                tabId: e.tabId
                                            })
                                        }
                                        ), 1e4)
                                    }
                                    ))
                                } else
                                    _.push(s),
                                    chrome.storage.local.set({
                                        general_post_urls: _
                                    }),
                                    r.appBaseBackendUrl && await c(_)
                            }
                            ), 1e3)
                        }
                        ))
                    } else
                        d = e.postData.clone ? null != e.postData.pageName ? "settings.html?user=" + e.postData.user + "&post_id=" + C + "&pages=" + e.postData.pageName + "&clone=true&postId=" + e.postData.id : "settings.html?user=" + e.postData.user + "&post_id=" + C + "&clone=true&postId=" + e.postData.id : null != e.postData.pageName ? "settings.html?user=" + e.postData.user + "&post_id=" + C + "&pages=" + e.postData.pageName : "settings.html?user=" + e.postData.user + "&post_id=" + C,
                        console.log("settingsUrl : ", d),
                        window.location.href = chrome.runtime.getURL(d);
                else
                    S(p)
            }
            ), 2e3),
            h = t)
        }
        function S(e) {
            n("html,body").animate({
                scrollTop: n(e).offset().top - 15
            }, "slow")
        }
        n(document).ready((function() {
            chrome.storage.local.get(["store"], (function(e) {
                if (console.log("res ::: ", e),
                console.log("Checkig logged in already or not", s.checkAccessToken(e)),
                s.checkAccessToken(e)) {
                    chrome.runtime.onMessage.addListener(M),
                    t = e.store.user.email,
                    o = r.extId,
                    fetch("https://app.kyubi.io/api/end-user/get-plan", {
                        method: "POST",
                        mode: "cors",
                        headers: {
                            "Content-Type": "application/json",
                            Accept: "application/json"
                        },
                        body: JSON.stringify({
                            email: t,
                            extnsion_id: o
                        }),
                        redirect: "follow"
                    }).then(e => e.json()).then(e => {
                        0 != e.payload.length && (g = e.payload.plan_details.id)
                    }
                    ).catch(e => {}
                    ),
                    console.log(A.facebook.test(window.location.href)),
                    A.facebook.test(window.location.href) && (console.log(A.facebook.test(window.location.href)),
                    setTimeout((function() {
                        const e = n("h1.x1heor9g.x1qlqyl8.x1pd3egz.x1a2a7pz").last();
                        console.log("option ::::::::------------------------------- ", e),
                        e.length && (console.log(e.length),
                        chrome.storage.local.get(["userFBData"], (function(t) {
                            const o = e[0].textContent
                              , n = o.split("(")[0];
                            console.log("profile : ", o),
                            console.log("username : ", n),
                            console.log("userFBData : ", t.userFBData);
                            const s = window.location.href
                              , a = s.split("?").pop();
                            const isPostPage = /permalink\.php|story_fbid|pfbid|\/posts\//i.test(s);
                            (null == t.userFBData || "yes" == t.userFBData.saveName) && !isPostPage && (I = {
                                username: n,
                                profile: s,
                                userID: a,
                                saveName: "yes"
                            },
                            !isPostPage && chrome.storage.local.set({
                                userFBData: I
                            }))
                        }
                        )))
                    }
                    ), 6e3));
                    const s = '<div class="ext_loader" style="display:none"><svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid">\n    <circle cx="50" cy="50" r="32" stroke-width="8" stroke="#4267b2" stroke-dasharray="50.26548245743669 50.26548245743669" fill="none" stroke-linecap="round" transform="rotate(63.8978 50 50)">\n    <animateTransform attributeName="transform" type="rotate" dur="1s" repeatCount="indefinite" keyTimes="0;1" values="0 50 50;360 50 50"></animateTransform>\n    </circle>\n    <circle cx="50" cy="50" r="23" stroke-width="8" stroke="rgba(66, 103, 178, 0.13725806451612899)" stroke-dasharray="36.12831551628262 36.12831551628262" stroke-dashoffset="36.12831551628262" fill="none" stroke-linecap="round" transform="rotate(-63.8978 50 50)">\n    <animateTransform attributeName="transform" type="rotate" dur="1s" repeatCount="indefinite" keyTimes="0;1" values="0 50 50;-360 50 50"></animateTransform>\n    </circle>\n    </svg></div>';
                    n("body").prepend(s),
                    D(),
                    T(document.body, (function() {
                        D()
                    }
                    ))
                }
                var t, o
            }
            ))
        }
        ))
    },
    24: function(e, t) {},
    25: function(e, t) {},
    26: function(e, t) {},
    27: function(e, t) {},
    28: function(e, t) {},
    29: function(e, t) {},
    30: function(e, t) {},
    31: function(e, t) {
        function o(e) {
            var t = new Error("Cannot find module '" + e + "'");
            throw t.code = "MODULE_NOT_FOUND",
            t
        }
        o.keys = function() {
            return []
        }
        ,
        o.resolve = o,
        e.exports = o,
        o.id = 31
    },
    32: function(e, t) {},
    33: function(e, t, o) {
        const n = jQuery = o(0)
          , s = o(2)
          , {param: a, post: l} = (o(1),
        o(0));
        let r = {}
          , c = null;
        const u = window.location.href;
        let p, d = null;
        const g = () => {
            d = chrome.runtime.connect({
                name: "port"
            }),
            d.onDisconnect.addListener( () => {
                g()
            }
            )
        }
        ;
        let m, h;
        g();
        function f(e, t, o) {
            switch (console.log("param in cb listener ::::::::::::: ", e),
            e.action) {
            case "startReplying":
                c = e.payload.tabId,
                r = e.payload,
                console.log("Payload from cblistner : ", r),
                notifID = e.payload.card_title,
                n = r,
                s.getSettings().then(e => {
                    payloadIndex = e.findIndex(e => n.post_url == e.post_url)
                }
                ),
                async function(e) {
                    await async function(e, t=null, o=null) {
                        var n = await s.getSettings();
                        if (console.log("settings : ", n),
                        null !== n)
                            for (let t in n)
                                n[t].post_url && n[t].post_url === e.post_url && (n[t].tabId = e.tabId,
                                await s.saveSettings(n))
                    }(e),
                    s.createLoader(e.post_url, e.card_title),
                    chrome.storage.local.remove(["fbId", "dtsg", "feedbackId"], (function() {
                        chrome.runtime.lastError ? console.error(chrome.runtime.lastError) : console.log("Data removed successfully")
                    }
                    ));
                    var t = !1;
                    u.includes("groups") ? (console.log("Inside processComments, the URL contains groups"),
                    t = !0) : console.log("The URL does not contain groups");
                    let o = e.latest_post
                      , n = []
                      , a = null
                      , l = null
                      , r = !0
                      , i = 0
                      , c = {
                        totalComments: e.totalComments > 0 ? e.totalComments : 0,
                        replyCount: e.replyCount > 0 ? e.replyCount : 0
                    };
                    if (e.replyCount > 0 && e.totalComments > 0) {
                        const t = e.replyCount > 1 ? "replies" : "reply"
                          , o = document.getElementById("reply-counts");
                        o.textContent = e.replyCount + " " + t + " sent out of " + e.totalComments + " on your behalf ....",
                        o.style.display = "block"
                    }
                    const p = parseInt(e.min_time)
                      , d = "" != e.random_delay ? parseInt(e.random_delay) : 0
                      , g = d > 1 ? p + Math.floor(Math.random() * (d - 1 + 1)) + 1 : p;
                    do {
                        console.log("Calling getAlltheComments :: ", i++);
                        const t = await s.getAlltheComments(l, a, e);
                        let o = [];
                        o = await s.isCommentEligibleForReply(t.comments, e),
                        n = n.concat(o),
                        console.log("Comments to reply :: ", n),
                        t.afterCounts > 0 ? (r = !0,
                        a = t.afterCounts >= 50 ? 50 : t.afterCounts,
                        l = t.endcursor,
                        await y(2e4)) : r = !1
                    } while (r);
                    const m = c.replyCount - (c.totalComments - n.length) + c.totalComments;
                    if (c = {
                        totalComments: m,
                        replyCount: c.replyCount
                    },
                    s.increaseReplyCount(c.totalComments, c.replyCount, e),
                    "N" === o) {
                        let o = 0;
                        for (var h = n.length - 1; h >= 0; h--)
                            console.log("Processing comment: ", n[h]),
                            e.x_minutes && (o + 2) % e.x_replies == 0 ? (delay = 60 * e.x_minutes * 1e3,
                            console.log("Delay after x minutes :: ", delay)) : (delay = 1e3 * g,
                            console.log("Delay :: ", delay)),
                            c = {
                                totalComments: m,
                                replyCount: c.replyCount + 1
                            },
                            h === n.length - 1 && (delay = 0),
                            await s.replyComment(n[h], t, c, delay, e),
                            o++,
                            await y(5e3),
                            e.groupid && v(e, n[h])
                    } else
                        for (h = 0; h < n.length; h++)
                            console.log("Processing comment: ", n[h]),
                            e.x_minutes && (h + 2) % e.x_replies == 0 ? (delay = 60 * e.x_minutes * 1e3,
                            console.log("Delay after x minutes :: ", delay)) : (delay = 1e3 * g,
                            console.log("Delay :: ", delay)),
                            c = {
                                totalComments: m,
                                replyCount: c.replyCount + 1
                            },
                            0 === h && (delay = 0),
                            await s.replyComment(n[h], t, c, delay, e),
                            await y(5e3),
                            e.groupid && v(e, n[h]);
                    await y(1e4),
                    window.close()
                }(r);
                break;
            case "startGeneralPP":
                chrome.storage.local.set({
                    tabId: e.tabID
                }, (function() {}
                )),
                b(e);
                break;
            case "startGeneralppReply":
                console.log("coming here to start General PP reply :: ", e),
                b(e)
            }
            var n;
            return !0
        }
        function y(e) {
            return console.log("Waiting for seconds :::::: ", e / 1e3),
            new Promise(t => setTimeout(t, e))
        }
        async function v(e, t) {
            chrome.storage.local.get("fcmessages", (async function(o) {
                if (void 0 !== o.fcmessages) {
                    for (m = o.fcmessages,
                    h = e.groupid,
                    console.log("Group ID : ", h),
                    console.log("Group : ", m.groups),
                    i = 0; i < m.groups.length; ++i)
                        m.groups[i].id === h && (p = m.groups[i]);
                    const n = p.blocksPos
                      , s = await async function(e) {
                        return await e[Math.floor(Math.random() * e.length)]
                    }(n)
                      , a = await async function(e, t) {
                        let o = "";
                        for (var n = 0; n < e.length; n++)
                            o += n ? " " + await w(e[n]) : await w(e[n]),
                            console.log("constructMsg", o);
                        console.log("authorNam2e", t),
                        o = x(o, "{First_Name}", t.split(" ")[0]);
                        const s = t.split(" ")[1];
                        return s && null != s ? await x(o, "{Last_Name}", t.split(" ")[1]) : await x(o, "{Last_Name}", "")
                    }(s, t.authorName)
                      , l = {
                        action: "sendMessage",
                        userData: {
                            userId: t.entityId,
                            authorName: t.authorName,
                            message: a
                        }
                    };
                    await d.postMessage(l)
                }
            }
            ))
        }
        function x(e, t, o) {
            return e.replace(new RegExp(t,"g"), o)
        }
        async function w(e) {
            if (isNaN(parseInt(e)))
                return await e;
            {
                const t = await m.segments.find(t => parseInt(t.id) === e)
                  , o = Math.floor(Math.random() * t.blocks.length);
                return await t.blocks[o]
            }
        }
        async function b(e) {
            console.log("General pp paylaod inside processCommentsGeneralPP :: ", e);
            const t = e.position
              , o = e.generalPayloads[t]
              , n = e.payload;
            n.latest_post;
            const a = o.replyCounts > 1 ? o.replyCounts + " replies " : o.replyCounts + " reply ";
            s.createLoader(n.post_url, n.card_title);
            const l = document.getElementById("reply-counts");
            l.textContent = a + " sent out of " + o.totalComments + " on your behalf ...",
            l.style.display = "block",
            chrome.storage.local.remove(["fbId", "dtsg", "feedbackId"], (function() {
                chrome.runtime.lastError ? console.error(chrome.runtime.lastError) : console.log("Data removed successfully")
            }
            ));
            var r = !1;
            u.includes("groups") ? (console.log("Inside processComments, the URL contains groups", u),
            r = !0) : console.log("The URL does not contain groups", u);
            const i = parseInt(n.min_time)
              , c = "" != n.random_delay ? parseInt(n.random_delay) : 0
              , p = c > 1 ? i + Math.floor(Math.random() * (c - 1 + 1)) + 1 : i;
            if (o.comments.length || 1 != o.hasMoreComments)
                o.comments.length || 0 != o.hasMoreComments || (await e.generalPayloads.splice(t, 1),
                console.log("Payload after splice of element ::", t, e.generalPayloads));
            else {
                const a = await s.getAlltheComments(null, null);
                let l = [];
                l = await s.isCommentEligibleForReply(a.comments, n),
                console.log("Comments to reply:: ", l),
                o.comments = l,
                o.totalComments = o.totalComments + l.length,
                o.feedback_id = a.feedback_id,
                l.length && a.afterCounts > 0 ? (o.hasMoreComments = !0,
                o.afterCounts = a.afterCounts >= 50 ? 50 : a.afterCounts,
                o.endcursor = a.endcursor) : (o.hasMoreComments = !1,
                l.length || (e.generalPayloads.splice(t, 1),
                console.log("Payload after splice of element ::", t, e.generalPayloads)))
            }
            if (o.comments.length) {
                console.log("Processing comment: ", o.comments[0]),
                n.x_minutes && (count + 2) % n.x_replies == 0 ? (delay = 60 * n.x_minutes * 1e3,
                console.log("Delay after x minutes :: ", delay)) : (delay = 1e3 * p,
                console.log("Delay :: ", delay));
                const t = o.comments[0];
                await s.replyComment(t, r, null, delay, o),
                o.replyCounts += 1,
                await o.comments.shift(),
                console.log("Comments to reply now for this post :: ", o.comments),
                e.payload.groupid && await v(e.payload, t)
            }
            e.generalPayloads.length ? (e.position >= e.generalPayloads.length - 1 ? e.position = 0 : e.position = e.position + 1,
            e.payload.post_url = e.generalPayloads[e.position].post_url,
            e.action = "generalppReplyNextPost",
            d.postMessage(e)) : d.postMessage({
                action: "stopGeneralPP"
            })
        }
        n(document).ready((function() {
            console.log("content.js is running"),
            chrome.runtime.onMessage.addListener(f),
            console.log("Listner is added :: "),
            chrome.storage.local.get(["userFBData"], (function(e) {
                userData = e.userFBData
            }
            ))
        }
        ))
    },
    34: function(e, t, o) {
        const n = o(1);
        async function s(e, t, o) {
            switch (e.action) {
            case "messagingThroughTabFB":
                console.log("Message received..................", e),
                l(e)
            }
        }
        console.log("Content script loaded from sendMessage.js "),
        $(document).ready((function() {
            console.log("content.js is running"),
            chrome.runtime.onMessage.addListener(s),
            console.log("CB Listner is added :: ")
        }
        ));
        const a = {
            languageForContinue: ['div[aria-label="Continue"]', 'div[aria-label="Continuar"]', 'div[aria-label="Lanjutkan"]', 'div[aria-label="Continuar"]', 'div[aria-label="Continuer"]', 'div[aria-label="Doorgaan"]', 'div[aria-label="Weiter"]', 'div[aria-label="Продолжить"]', 'div[aria-label="次へ"]', 'div[aria-label="जारी रखें"]', 'div[aria-label="Continua"]', 'div[aria-label="Doorgaan"]', 'div[aria-label="Devam"]', 'div[aria-label="Tovább"]', 'div[aria-label="Fortsett"]', 'div[aria-label="Продължаване"]', 'div[aria-label="Kontynuuj"]']
        };
        jQuery.fn.extend({
            mclick: function() {
                var e = document.createEvent("MouseEvents");
                return e.initMouseEvent("click", !0, !0, window, 0, 0, 0, 0, 0, !1, !1, !1, !1, 0, null),
                $(this).each((function() {
                    $(this)[0].dispatchEvent(e)
                }
                ))
            }
        });
        const l = async function(e) {
            console.log("Inside message pasting function...", e),
            $("body").append('<div class="settings_overlay"><span></span></div>'),
            $(".settings_overlay").css("display", "block"),
            $(".settings_overlay > span").html("<img src=" + chrome.runtime.getURL(n.logo.large_icon) + ' alt="Logo" style="display: block; margin: 0 auto;"> <br>' + n.appName + " is sending Message....<br><br>Please don't close the tab<br><br>"),
            console.log("Inside message pasting function ::::: ");
            const t = async (e, t) => {
                const o = setTimeout((async function() {
                    chrome.runtime.sendMessage({
                        action: "activateTab"
                    }, async n => {
                        console.log(n.status);
                        const s = document.querySelector('div[aria-label="Message"][contenteditable="true"][role="textbox"][spellcheck="true"]');
                        if (console.log("input area", s),
                        s) {
                            if (console.log("input area is not empty"),
                            clearInterval(o),
                            s.focus(),
                            e) {
                                const t = new Blob([e],{
                                    type: "text/plain"
                                });
                                console.log("textBlob", t);
                                let o = new ClipboardItem({
                                    "text/plain": t
                                });
                                console.log("textClipboardItem", o),
                                await navigator.clipboard.write([o]),
                                console.log("Text pasted now ::"),
                                document.execCommand("paste"),
                                setTimeout( () => {
                                    $('input[type="submit" i]').length && $('input[type="submit" i]').click();
                                    const e = [...document.querySelectorAll('div[aria-label*="enter" i]')].pop();
                                    e && e.click()
                                }
                                , 2e3),
                                setTimeout( () => {
                                    chrome.runtime.sendMessage({
                                        action: "closeWindow"
                                    })
                                }
                                , 15e3)
                            }
                        } else
                            console.log("Cannot find input_area"),
                            chrome.runtime.sendMessage({
                                action: "switchToTab",
                                tabId: t
                            }),
                            chrome.runtime.sendMessage({
                                action: "closeWindow"
                            })
                    }
                    )
                }
                ), 3e3)
            }
            ;
            setTimeout(async () => {
                "business.facebook.com" !== window.location.host && (console.log("window.location.host", window.location.host),
                console.log("$(languageDOM.languageForContinue.toString())", $(a.languageForContinue.toString())),
                chrome.runtime.sendMessage({
                    action: "getActiveTab"
                }, (async function(o) {
                    console.log("Parameters ::", e);
                    const n = o.tabId
                      , s = e.message;
                    console.log("constructedMsg from POST PROFITSSSSSS :: ", s),
                    (async (e, o) => {
                        if ($(a.languageForContinue.toString()).length)
                            console.log("Continue button is present............"),
                            $(a.languageForContinue.toString()).click(),
                            t(e, o);
                        else if ($(a.languageForContinue.toString()).length)
                            console.log("Continue button is not present"),
                            t(e, o);
                        else {
                            const n = document.querySelectorAll('div[role="button"]')
                              , s = Array.from(n).filter(e => "Continue" === e.innerText.trim());
                            console.log("continueButton", s[0]),
                            s[0] ? (s[0].click(),
                            t(e, o)) : t(e, o)
                        }
                    }
                    )(s, n)
                }
                )))
            }
            , 1e4)
        }
    }
});
