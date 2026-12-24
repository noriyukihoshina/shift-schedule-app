
    function updateMasterNavLinks(targetTerm) {
        const curTerm = targetTerm
            || (document.getElementById('masterTermSelect') && document.getElementById('masterTermSelect').value)
            || (document.getElementById('termSelect') && document.getElementById('termSelect').value)
            || (document.getElementById('termStartDate') && document.getElementById('termStartDate').value)
            || '2026-04-01';
        document.querySelectorAll('.dept-nav-container a, a.dept-nav-btn, a[title*="病棟テーブル"], a.master-dept-link').forEach(btn => {
            let href = btn.getAttribute('href');
            if (!href || href.includes('javascript:')) return;
            const baseUrl = href.split('?')[0];
            if (baseUrl.includes('index.html') || baseUrl.includes('master') || baseUrl.includes('マスター')) {
                const newHref = `${baseUrl}?term=${encodeURIComponent(curTerm)}`;
                btn.setAttribute('href', newHref);
            } else {
                const newHref = `${baseUrl}?from=master&term=${encodeURIComponent(curTerm)}`;
                btn.setAttribute('href', newHref);
            }
        });
    }

    // ★ ユーザー指示: ターム切替直後の非同期タイミングでも100%確実に選択中タームで他テーブルへ遷移させるクリック時リアルタイム補正
    if (typeof document !== 'undefined') {
        document.addEventListener('click', (e) => {
            const link = e.target && e.target.closest ? e.target.closest('.dept-nav-container a, a.dept-nav-btn, a[title*="病棟テーブル"], a.master-dept-link') : null;
            if (!link) return;
            const href = link.getAttribute('href');
            if (!href || href.includes('javascript:')) return;
            const sel = document.getElementById('masterTermSelect') || document.getElementById('termSelect');
            const curTerm = (sel && sel.value) || (document.getElementById('termStartDate') && document.getElementById('termStartDate').value) || '2026-04-01';
            const baseUrl = href.split('?')[0];
            if (baseUrl.includes('index.html') || baseUrl.includes('master') || baseUrl.includes('マスター')) {
                link.setAttribute('href', `${baseUrl}?term=${encodeURIComponent(curTerm)}`);
            } else {
                link.setAttribute('href', `${baseUrl}?from=master&term=${encodeURIComponent(curTerm)}`);
            }
        }, true);
    }

// ★ 出勤記号判定（全病棟・全職種共通）
function isWorkSymbol(sym) {
    if (!sym || typeof sym !== 'string') return false;
    const s = sym.trim();
    if (s === '○' || s === '〇' || s === '早' || s === '遅' || s === 'E' || s === '8時' || s === '出' || s === '出勤' || s === 'ハヤ' || s === 'オソ' || s === 'イブ') return true;
    if (['A', 'B', 'C', 'D', 'F', 'G'].includes(s)) return true;
    return false;
}

// ★ 半休・半勤記号判定
function isHalfDuty(sym) {
    if (!sym || typeof sym !== 'string') return false;
    return sym.includes('/');
}

// ★ リフレッシュ休暇記号判定（上1〜5、下1〜3。これらはいかなる場合も赤字固定にせず通常黒字！）
function isRefreshHolidaySymbol(sym) {
    if (!sym || typeof sym !== 'string') return false;
    const cleanSym = sym.trim();
    if (['上1', '上2', '上3', '上4', '上5', '下1', '下2', '下3'].includes(cleanSym)) return true;
    if (cleanSym.startsWith('上') || cleanSym.startsWith('下') || cleanSym.includes('リフ')) return true;
    return false;
}

// ★ 有給休暇・特別休暇記号判定（「特」は有休と完全に同じ扱い）
function isPaidHolidaySymbol(sym) {
    if (!sym || typeof sym !== 'string') return false;
    const cleanSym = sym.trim();
    return cleanSym === '有' || cleanSym === '有休' || cleanSym === '特' || cleanSym === '特休' || cleanSym === '有/休' || cleanSym === '休/有';
}

// ★ 純粋公休記号判定
function isPublicOffSymbol(sym) {
    if (!sym || typeof sym !== 'string') return false;
    const cleanSym = sym.trim();
    return cleanSym === '休';
}

/**
 * 勤務表作成システム - アプリケーションロジック (app.js)
 * 最新版:
 * - 8時可フラグ: 1〜9番目のスタッフのみON（現場の実態に完全一致）
 * - 8時勤務の優先割当＆8時可能スタッフの早遅Eからの温存保護
 * - Excel出力: 事前希望枠を「赤字の太字（Bold）」で確実にエクスポート
 * - 作業完了通知音「ポン♪」機能（Web Audio API）
 * - 障壁セルの薄いブルー網掛け＆解消時の自動クリア
 */

document.addEventListener('DOMContentLoaded', () => {

    // ★ ユーザー指示: 罫線の縦太線が火曜日と水曜日の間に引かれているが、土曜日と日曜日の間に引いて。
    // カレンダー日付が土曜日（wIdx === 5）の列の右側に border-thick-right を付与するヘルパー
    
    // ★ 添付1: 4/28と出勤集計の間にはさらに太い線（border-thickest-right）、土曜日は太線（border-thick-right）
    function getDayBorderClass(d) {
        if (d === NUM_DAYS - 1) return 'border-thickest-right';
        if (isSaturdayCol(d)) return 'border-thick-right';
        return '';
    }

    function isSaturdayCol(d) {
        try {
            const t = (typeof currentTerm !== 'undefined' && currentTerm && currentTerm.dates) ? currentTerm : getTermInfo();
            if (t && t.dates && t.dates[d]) {
                return t.dates[d].wIdx === 5;
            }
        } catch (e) {}
        // フォールバック: 2026年4月開始（4/1水曜=wIdx2）の場合、d=3, 10, 17, 24が土曜日
        return ((d + 1) % 7 === 4);
    }


    // ==========================================
    // ★ 正規13ターム定義 ＆ セレクター制御
    // ==========================================
    function generateAllTerms() {
        const years = [2026, 2027];
        const allTerms = [];

        years.forEach(year => {
            let cur = new Date(year, 3, 1); // 4月1日
            for (let t = 1; t <= 12; t++) {
                const sDate = new Date(cur);
                const eDate = new Date(cur);
                eDate.setDate(cur.getDate() + 27);

                const sStr = `${sDate.getFullYear()}-${String(sDate.getMonth() + 1).padStart(2, '0')}-${String(sDate.getDate()).padStart(2, '0')}`;
                const eStr = `${eDate.getFullYear()}-${String(eDate.getMonth() + 1).padStart(2, '0')}-${String(eDate.getDate()).padStart(2, '0')}`;

                allTerms.push({
                    year,
                    termNo: t,
                    startDate: sStr,
                    endDate: eStr,
                    numDays: 28,
                    isTerm13: false,
                    label: `【${year}年度 第${t}ターム】 ${sDate.getMonth() + 1}/${sDate.getDate()} 〜 ${eDate.getMonth() + 1}/${eDate.getDate()} (28日間)`
                });

                cur.setDate(cur.getDate() + 28);
            }

            // 第13ターム: 3月3日(平年) 〜 3月31日 (29日間・年度末)
            const t13Start = new Date(cur);
            const t13End = new Date(year + 1, 2, 31);
            const diffDays = Math.round((t13End - t13Start) / (1000 * 60 * 60 * 24)) + 1;

            const s13Str = `${t13Start.getFullYear()}-${String(t13Start.getMonth() + 1).padStart(2, '0')}-${String(t13Start.getDate()).padStart(2, '0')}`;
            const e13Str = `${t13End.getFullYear()}-${String(t13End.getMonth() + 1).padStart(2, '0')}-${String(t13End.getDate()).padStart(2, '0')}`;

            allTerms.push({
                year,
                termNo: 13,
                startDate: s13Str,
                endDate: e13Str,
                numDays: diffDays,
                isTerm13: true,
                label: `【${year}年度 第13ターム】 ${t13Start.getMonth() + 1}/${t13Start.getDate()} 〜 ${t13End.getMonth() + 1}/${t13End.getDate()} (${diffDays}日間・年度末調整)`
            });
        });

        return allTerms;
    }

    const GLOBAL_TERMS = generateAllTerms();

    function findTermByStartDate(startDate) {
        if (!startDate) return GLOBAL_TERMS.find(t => t.startDate === '2026-04-01') || GLOBAL_TERMS[0];
        const match = GLOBAL_TERMS.find(t => t.startDate === startDate);
        if (match) return match;

        // もし一致しない日付の場合、その日付が含まれるタームまたは最も近いタームを返す
        const targetTime = new Date(startDate + 'T00:00:00').getTime();
        if (!isNaN(targetTime)) {
            for (const t of GLOBAL_TERMS) {
                const sTime = new Date(t.startDate + 'T00:00:00').getTime();
                const eTime = new Date(t.endDate + 'T23:59:59').getTime();
                if (targetTime >= sTime && targetTime <= eTime) {
                    return t;
                }
            }
        }
        return GLOBAL_TERMS.find(t => t.startDate === '2026-04-01') || GLOBAL_TERMS[0];
    }

    // ★ コメント（備考欄）や氏名の文字化け・制御文字・Excel改行エスケープを除去するサニタイザ
    function cleanTextValue(val) {
        if (val === undefined || val === null) return '';
        return String(val)
            .replace(/_x000[dDaA]_/g, ' ')
            .replace(/\uFFFD/g, '')
            .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
            .replace(/[\r\n]+/g, ' ')
            .trim();
    }

    function escapeHtmlText(val) {
        return cleanTextValue(val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeXmlText(val) {
        return cleanTextValue(val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    // ★ 「係長」「主任」「副主任」の択一（排他）制御ヘルパー
    function enforceRoleExclusivity(staff, preferredFlag = null) {
        if (!staff) return;
        const roleFlags = ['isSectionChief', 'isChief', 'isSubChief'];
        if (preferredFlag && roleFlags.includes(preferredFlag) && staff[preferredFlag]) {
            roleFlags.forEach(rf => {
                if (rf !== preferredFlag) staff[rf] = false;
            });
            return;
        }
        // 優先指定がない場合は 係長 > 主任 > 副主任 の優先順で1つのみに絞る
        if (staff.isSectionChief) {
            staff.isChief = false;
            staff.isSubChief = false;
        } else if (staff.isChief) {
            staff.isSubChief = false;
        }
    }

    let termSelectorInitialized = false;
    function initTermSelector() {
        const select = document.getElementById('termSelect');
        if (!select) return;

        const urlTermParam = (new URLSearchParams(window.location.search)).get('term');
        const curStart = urlTermParam || (shouldSyncGlobalTerm
            ? (localStorage.getItem(STORAGE_KEY_GLOBAL_CURRENT_TERM) || localStorage.getItem(STORAGE_KEY_LAST_ACTIVE) || localStorage.getItem('shift_schedule_current_start_date') || document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01')
            : (localStorage.getItem(STORAGE_KEY_LAST_ACTIVE) || document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01'));
        currentWorkingStartDate = curStart;
        const startDateInput = document.getElementById('termStartDate');
        if (startDateInput) startDateInput.value = curStart;
        getTermInfo(curStart);
        select.innerHTML = '';
        GLOBAL_TERMS.forEach(t => {
            const opt = document.createElement('option');
            opt.value = t.startDate;
            opt.textContent = t.label;
            if (t.startDate === curStart) opt.selected = true;
            select.appendChild(opt);
        });

        // ★ ver.40.5: 全タブ共通タブバー右端のターム切替コントロールと同期
        if (typeof syncTabBarTermSelect === 'function') syncTabBarTermSelect(curStart);

        if (termSelectorInitialized) return;
        termSelectorInitialized = true;

        select.addEventListener('change', () => {
            const newDate = select.value;
            if (!newDate || newDate === currentWorkingStartDate) return;

            // ★ マスターテーブルの場合: 病棟個別のスタッフ初期化を行わず、全病棟統合ビューを即座に再描画！
            if (isMaster) {
                currentWorkingStartDate = newDate;
                const startDateInput = document.getElementById('termStartDate');
                if (startDateInput) startDateInput.value = newDate;

                localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, newDate);
                localStorage.setItem(STORAGE_KEY_GLOBAL_CURRENT_TERM, newDate);
                localStorage.setItem('shift_schedule_current_start_date', newDate);
                try {
                    const u = new URL(window.location.href);
                    u.searchParams.set('term', newDate);
                    window.history.replaceState({}, '', u.toString());
                } catch (e) {}
                if (typeof updateMasterNavLinks === 'function') {
                    updateMasterNavLinks(newDate); // ★ ターム変更時に他病棟へのリンクURLを即座に新しいタームに更新！
                }

                const termInfo = getTermInfo(newDate);
                const endDisplay = document.getElementById('termEndDateDisplay');
                if (endDisplay && termInfo.last) {
                    const lastY = termInfo.last.dateObj.getFullYear();
                    const lastM = String(termInfo.last.m).padStart(2, '0');
                    const lastD = String(termInfo.last.day).padStart(2, '0');
                    endDisplay.textContent = `${lastY}-${lastM}-${lastD}`;
                }
                const termBadge = document.getElementById('termTitleBadge') || document.getElementById('termLabelBadge');
                if (termBadge) termBadge.textContent = termInfo.badgeText;
                const daysBadge = document.getElementById('termDaysBadge');
                if (daysBadge) daysBadge.textContent = `${termInfo.dates.length}日間`;

                const checkTitle = document.getElementById('checkTitleDisplay');
                if (checkTitle) {
                    checkTitle.textContent = `🏢 ${termInfo.title}（全フロア統合サマリー＆勤務詳細集約）`;
                }

                showToast(`📅 マスターテーブル: ${termInfo.title} に切り替えました`);

                // クラウドから最新データを同期して統合テーブルを即時再描画
                if (typeof pullStateFromCloud === 'function') {
                    pullStateFromCloud(true, false).then(() => {
                        if (typeof renderMasterIntegrationView === 'function') renderMasterIntegrationView();
                        if (typeof renderOffsetTab === 'function') renderOffsetTab();
                        if (typeof renderStatsDashboard === 'function') {
                            renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
                        }
                        if (typeof syncTabBarTermSelect === 'function') syncTabBarTermSelect(newDate);
                    }).catch(() => {
                        if (typeof renderMasterIntegrationView === 'function') renderMasterIntegrationView();
                        if (typeof renderOffsetTab === 'function') renderOffsetTab();
                        if (typeof renderStatsDashboard === 'function') {
                            renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
                        }
                        if (typeof syncTabBarTermSelect === 'function') syncTabBarTermSelect(newDate);
                    });
                } else {
                    if (typeof renderMasterIntegrationView === 'function') renderMasterIntegrationView();
                    if (typeof renderOffsetTab === 'function') renderOffsetTab();
                    if (typeof renderStatsDashboard === 'function') {
                        renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
                    }
                    if (typeof syncTabBarTermSelect === 'function') syncTabBarTermSelect(newDate);
                }
                return;
            }

            // ★ ver.40.5: ターム切替前のアクティブタブを記憶（切替後も同じタブに留まる）
            const prevActiveTabBtn = document.querySelector('.tab-btn.active');
            const prevActiveTabId = prevActiveTabBtn ? prevActiveTabBtn.getAttribute('data-tab') : null;

            // 直前の期間データとスタッフマスターを確実に保存
            saveStaffMaster();
            saveCurrentTermToStorage(currentWorkingStartDate);

            // 新しい期間に切り替え
            currentWorkingStartDate = newDate;
            const startDateInput = document.getElementById('termStartDate');
            if (startDateInput) startDateInput.value = newDate;

            const term = findTermByStartDate(newDate);
            const stdHolidaySelect = document.getElementById('standardHolidaySelect');

            if (localStorage.getItem(`${STORAGE_KEY_PREFIX}${newDate}`)) {
                loadTermFromStorage(newDate);
                if (term && term.isTerm13 && stdHolidaySelect && stdHolidaySelect.value === '8.0') {
                    stdHolidaySelect.value = '8.5';
                    saveCurrentTermToStorage(newDate);
                }
                showToast(`📁 期間「${term ? term.label : newDate}」の保存データを読み込みました`);
            } else {
                initNewTerm(newDate);
                if (term && term.isTerm13) {
                    showToast(`📅 ${term.year}年度 第13ターム（年度末 ${term.numDays}日間）を選択しました（公休枠: 8.5日）`);
                } else {
                    showToast(`🆕 新規期間「${term ? term.label : newDate}」の編集を開始しました`);
                }
            }
            localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, newDate);
            if (shouldSyncGlobalTerm) {
                localStorage.setItem(STORAGE_KEY_GLOBAL_CURRENT_TERM, newDate);
                localStorage.setItem('shift_schedule_current_start_date', newDate);
            }
            try {
                const u = new URL(window.location.href);
                if (u.searchParams.has('term') || u.searchParams.get('from') === 'master') {
                    u.searchParams.set('term', newDate);
                    window.history.replaceState({}, '', u.toString());
                }
            } catch (e) {}
            if (typeof updateMasterNavLinks === 'function') {
                updateMasterNavLinks(newDate);
            }
            renderSavedTermsSelect();

            // 終了日・バッジ・タイトルの動的更新
            const termInfo = getTermInfo(newDate);
            const endDisplay = document.getElementById('termEndDateDisplay');
            if (endDisplay && termInfo.last) {
                const lastY = termInfo.last.dateObj.getFullYear();
                const lastM = String(termInfo.last.m).padStart(2, '0');
                const lastD = String(termInfo.last.day).padStart(2, '0');
                endDisplay.textContent = `${lastY}-${lastM}-${lastD}`;
            }
            const termBadge = document.getElementById('termTitleBadge') || document.getElementById('termLabelBadge');
            if (termBadge) termBadge.textContent = termInfo.badgeText;
            const daysBadge = document.getElementById('termDaysBadge');
            if (daysBadge) daysBadge.textContent = `${termInfo.dates.length}日間`;

            // ★ ver.40.5: どのタブ（①補正設定〜⑤集計データ）を開いていても即座に最新ターム内容へ再描画＆元タブ位置を維持
            if (prevActiveTabId) {
                const targetTabBtn = document.querySelector(`.tab-btn[data-tab="${prevActiveTabId}"]`);
                const targetPanel = document.getElementById(prevActiveTabId);
                if (targetTabBtn && targetPanel && !targetPanel.classList.contains('active')) {
                    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
                    targetTabBtn.classList.add('active');
                    targetPanel.classList.add('active');
                }
            }
            if (typeof renderOffsetTab === 'function') renderOffsetTab();
            if (typeof renderStatsDashboard === 'function') {
                renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
            }
            if (typeof syncTabBarTermSelect === 'function') syncTabBarTermSelect(newDate);
        });
    }

    // ★ スタッフ属性マスターの保存（タームを切り替えても・リロードしてもトグルや設定を完全維持）
    // ※ 備考（remarks）はターム固有情報のためマスターには含めず、ターム間での混入・引き継ぎを防止する
    function saveStaffMaster() {
        try {
            const masterList = staffList.map(s => {
                enforceRoleExclusivity(s);
                return {
                    id: s.id,
                    name: cleanTextValue(s.name),
                    isUnused: !!s.isUnused,
                    floor: s.floor || '',
                    section: s.section || '',
                    can8: !!s.can8,
                    noEarly: !!s.noEarly,
                    noLate: !!s.noLate,
                    noEve: !!s.noEve,
                    canSched: !!s.canSched,
                    isSectionChief: !!s.isSectionChief,
                    isChief: !!s.isChief,
                    isSubChief: !!s.isSubChief,
                    isHalf: !!s.isHalf,
                    isZeroCount: !!s.isZeroCount,
                    isFirstYear: !!s.isFirstYear,
                    lifeSection: s.lifeSection || '',
                    haSection: s.haSection || '',
                    jobTitle: s.jobTitle || '',
                    isFullTime: !!s.isFullTime,
                    allow6Consec: !!s.allow6Consec,
                    isLongLeave: !!s.isLongLeave,
                isSatSunOff: !!s.isSatSunOff,
                isSunOff: !!s.isSunOff,
                    prevName: cleanTextValue(s.prevName || '')
                };
            });
            window.localStorage.setItem(STORAGE_KEY_STAFF_MASTER, JSON.stringify(masterList));
            window.localStorage.setItem(`${STORAGE_KEY_STAFF_MASTER}_updatedAt`, new Date().toISOString());
            if (typeof scheduleCloudSync === 'function') {
                scheduleCloudSync(120);
            }
        } catch (e) {
            console.error('スタッフマスターの保存に失敗:', e);
        }
    }

    function applyMasterArrayToStaffList(masterList) {
        if (!Array.isArray(masterList)) return false;
        masterList.forEach((ms, idx) => {
            if (staffList[idx] && ms) {
                staffList[idx].name = cleanTextValue(ms.name) || staffList[idx].name;
                staffList[idx].isUnused = ms.isUnused !== undefined ? !!ms.isUnused : staffList[idx].isUnused;
                staffList[idx].floor = ms.floor !== undefined ? ms.floor : staffList[idx].floor;
                // ★ ver.37.7: 排他トグルをOFF（空文字）にした設定が古い値で復活しないよう !== undefined 判定へ厳格化
                staffList[idx].section = ms.section !== undefined ? ms.section : (staffList[idx].section || '');
                staffList[idx].lifeSection = ms.lifeSection !== undefined ? ms.lifeSection : (staffList[idx].lifeSection || '');
                staffList[idx].haSection = ms.haSection !== undefined ? ms.haSection : (staffList[idx].haSection || '');
                staffList[idx].jobTitle = ms.jobTitle !== undefined ? ms.jobTitle : (staffList[idx].jobTitle || '');
                staffList[idx].can8 = ms.can8 !== undefined ? !!ms.can8 : staffList[idx].can8;
                staffList[idx].noEarly = ms.noEarly !== undefined ? !!ms.noEarly : staffList[idx].noEarly;
                staffList[idx].noLate = ms.noLate !== undefined ? !!ms.noLate : staffList[idx].noLate;
                staffList[idx].noEve = ms.noEve !== undefined ? !!ms.noEve : staffList[idx].noEve;
                staffList[idx].canSched = ms.canSched !== undefined ? !!ms.canSched : staffList[idx].canSched;
                staffList[idx].isSectionChief = ms.isSectionChief !== undefined ? !!ms.isSectionChief : staffList[idx].isSectionChief;
                staffList[idx].isChief = ms.isChief !== undefined ? !!(ms.isChief || ms.chief) : staffList[idx].isChief;
                staffList[idx].isSubChief = ms.isSubChief !== undefined ? !!ms.isSubChief : staffList[idx].isSubChief;
                staffList[idx].isHalf = ms.isHalf !== undefined ? !!ms.isHalf : staffList[idx].isHalf;
                // 管理トグルONのスタッフは自動的にisZeroCountも保護
                staffList[idx].isZeroCount = ms.isZeroCount !== undefined ? !!ms.isZeroCount : (staffList[idx].lifeSection === '管理' ? true : staffList[idx].isZeroCount);
                staffList[idx].isFirstYear = ms.isFirstYear !== undefined ? !!ms.isFirstYear : !!staffList[idx].isFirstYear;
                staffList[idx].isFullTime = ms.isFullTime !== undefined ? !!ms.isFullTime : staffList[idx].isFullTime;
                staffList[idx].allow6Consec = ms.allow6Consec !== undefined ? !!ms.allow6Consec : !!staffList[idx].allow6Consec;
                staffList[idx].isLongLeave = ms.isLongLeave !== undefined ? !!ms.isLongLeave : !!staffList[idx].isLongLeave;
                staffList[idx].isSatSunOff = ms.isSatSunOff !== undefined ? !!ms.isSatSunOff : !!staffList[idx].isSatSunOff;
                staffList[idx].isSunOff = ms.isSunOff !== undefined ? !!ms.isSunOff : !!staffList[idx].isSunOff;
                staffList[idx].prevName = ms.prevName !== undefined ? cleanTextValue(ms.prevName || '') : (staffList[idx].prevName || '');
                // ※ remarks（備考）はターム固有のためマスターから上書きしない
                enforceRoleExclusivity(staffList[idx]);
            }
        });
        if (staffList.length > NUM_STAFF) {
            staffList = staffList.slice(0, NUM_STAFF);
        }
        return true;
    }

    function loadStaffMaster() {
        try {
            let raw = window.localStorage.getItem(STORAGE_KEY_STAFF_MASTER);
            if (!raw && !isST && !isLife) {
                // 旧キーからのフォールバック救済（※ ST・生活期は他病棟キーと混同しないようフォールバック禁止）
                raw = window.localStorage.getItem('shift_schedule_staff_master');
            }
            if (!raw) {
                // ★ 病院共有フォルダ・新規環境初回起動用: localStorageが空の場合、定義済みの最新マスターを自動適用！
                const deptKey = (appConfig.deptId || (isST ? 'st' : (isLife ? 'life' : (isMaster ? 'master' : (currentFloor ? currentFloor.toLowerCase() : 'master'))))).toLowerCase();
                const defaultMaster = (typeof DEFAULT_STAFF_MASTERS !== 'undefined') ? DEFAULT_STAFF_MASTERS[deptKey] : null;
                if (defaultMaster && Array.isArray(defaultMaster) && defaultMaster.length > 0) {
                    console.log(`[StaffMaster] 初回起動: 組み込みマスター(${deptKey})を自動適用します`);
                    const res = applyMasterArrayToStaffList(defaultMaster);
                    saveStaffMaster(); // 次回以降のローカル変更保持のため保存
                    return res;
                }
                return false;
            }
            const masterList = JSON.parse(raw);
            return applyMasterArrayToStaffList(masterList);
        } catch (e) {
            console.error('スタッフマスターの読込に失敗:', e);
            return false;
        }
    }

    // ★ 部署別パスワード認証モーダル制御（開くたびに要求、リロード時は不要）
    // ==========================================
    const DEFAULT_DEPT_PASSWORDS = {
        '1f': '111111',
        '1F': '111111',
        '2f': '222222',
        '2F': '222222',
        '3f': '333333',
        '3F': '333333',
        'south': '444444',
        '南': '444444',
        'life': '555555',
        'life_admin': '555555',
        'st': '666666',
        'ST': '666666',
        'master': '777777'
    };

    function checkDeptAuthentication() {
        const config = window.APP_CONFIG || { deptId: 'master', deptName: 'マスターテーブル' };
        const deptId = config.deptId || (document.body.className.match(/theme-([a-z0-9]+)/) ? document.body.className.match(/theme-([a-z0-9]+)/)[1] : 'master');
        const expectedPassword = config.password || DEFAULT_DEPT_PASSWORDS[deptId] || DEFAULT_DEPT_PASSWORDS[config.floor] || '777777';

        // ヘッダータイトルの更新
        const titleEl = document.querySelector('.header-title h1');
        if (titleEl && config.deptName) {
            titleEl.textContent = `勤務予定表 自動作成システム 〜 ${config.deptName} 〜`;
            document.title = `勤務予定表 自動作成システム - ${config.deptName}`;
        }

        // ★ パスワード認証制御:
        // Vercelなどの公開Webプレビュー以外（病院のローカルサーバー 127.0.0.1、イントラネット、file:）では
        // 各病棟を開くたびに必ずパスワード認証を要求して画面全体を安全にロック！
        const isPublicVercel = window.location.hostname.endsWith('vercel.app');
        if (isPublicVercel) {
            return; // 公開Webデモ時のみスキップ
        }

        const authKey = `auth_${deptId}`;
        const urlParams = new URLSearchParams(window.location.search);
        const isMasterNavigated = (urlParams.get('from') === 'master') && (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('auth_master') === 'true');
        // ★ リロード時は不要、ブラウザで新しく開くたびにパスワードを要求（sessionStorage）
        // ★ マスターテーブルから「?from=master」で明示的に遷移してきた統括セッションの場合のみ、パスワードを自動スキップ！
        // 単独バッチから直接起動した場合は、ブラウザ内にマスターの記憶があっても必ず自病棟パスワードを要求
        if (sessionStorage.getItem(authKey) === 'true' || isMasterNavigated) {
            return; // 同一セッションまたはマスターから遷移してきた統括管理者
        }

        // 各フロアのテーマカラー＆アイコン情報
        const themeInfo = {
            '1f': { color: '#2563eb', bg: '#eff6ff', name: '1階病棟', icon: '1階病棟.png' },
            '2f': { color: '#ea580c', bg: '#fff7ed', name: '2階病棟', icon: '2階病棟.png' },
            '3f': { color: '#16a34a', bg: '#f0fdf4', name: '3階病棟', icon: '3階病棟.png' },
            'south': { color: '#7c3aed', bg: '#faf5ff', name: '南病棟', icon: '南病棟.png' },
            'st': { color: '#0284c7', bg: '#f0f9ff', name: 'ST', icon: 'ST.png' },
            'life': { color: '#0d9488', bg: '#f0fdfa', name: '生活期', icon: '生活期.png' },
            'master': { color: '#b45309', bg: '#fefce8', name: 'マスターテーブル（統括）', icon: 'マスターテーブル.png' }
        }[deptId] || { color: '#0284c7', bg: '#f0f9ff', name: config.deptName || '勤務表システム', icon: 'マスターテーブル.png' };

        // 認証モーダルを動的生成して画面全体を安全にロック
        const overlay = document.createElement('div');
        overlay.id = 'deptAuthOverlay';
        overlay.className = 'auth-lock-overlay';

        overlay.innerHTML = `
            <div class="auth-modal-card">
                <div class="auth-modal-icon">
                    <img src="icons/${themeInfo.icon}" alt="${themeInfo.name}" style="width:72px; height:72px; border-radius:14px; box-shadow:0 6px 16px rgba(0,0,0,0.12); border:2px solid ${themeInfo.color}; object-fit:contain; background:#fff; padding:3px;">
                </div>
                <h3 class="auth-modal-title" style="color:${themeInfo.color};">【${themeInfo.name}】</h3>
                <p class="auth-modal-subtitle">セキュリティ認証が必要です。<br>設定されたパスワードを入力してください。</p>
                <div class="auth-input-group">
                    <input type="password" id="deptAuthPasswordInput" class="auth-password-input" maxlength="8" placeholder="••••••" autofocus autocomplete="off">
                    <div id="deptAuthErrorMsg" class="auth-error-text" style="display: none;">⚠️ パスワードが正しくありません</div>
                </div>
                <button type="button" id="deptAuthSubmitBtn" class="auth-submit-btn" style="background: linear-gradient(135deg, ${themeInfo.color} 0%, #0f172a 100%);">
                    🔓 ログインして勤務表を開く
                </button>
            </div>
        `;

        document.body.appendChild(overlay);

        const input = document.getElementById('deptAuthPasswordInput');
        const submitBtn = document.getElementById('deptAuthSubmitBtn');
        const errorMsg = document.getElementById('deptAuthErrorMsg');

        function tryAuth() {
            if (input.value === expectedPassword) {
                sessionStorage.setItem(authKey, 'true');
                if (isMaster) {
                    sessionStorage.setItem('auth_master', 'true');
                    sessionStorage.setItem('is_master_admin', 'true');
                }
                overlay.classList.add('hidden');
                setTimeout(() => {
                    overlay.remove();
                    const dNav = document.querySelector('.dept-nav-container');
                    if (dNav) {
                        const urlParams = new URLSearchParams(window.location.search);
                        const isMasterNav = (urlParams.get('from') === 'master') && (sessionStorage.getItem('auth_master') === 'true');
                        const showNav = isMaster || isMasterNav;
                        if (showNav) {
                            dNav.classList.remove('hidden-nav');
                            dNav.style.setProperty('display', 'flex', 'important');
                        } else {
                            dNav.classList.add('hidden-nav');
                            dNav.style.setProperty('display', 'none', 'important');
                        }
                    }
                }, 250);
            } else {
                errorMsg.style.display = 'block';
                input.value = '';
                input.focus();
                input.style.borderColor = '#dc2626';
                setTimeout(() => { input.style.borderColor = '#cbd5e1'; }, 1000);
            }
        }

        submitBtn.addEventListener('click', tryAuth);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') tryAuth();
        });

        setTimeout(() => input.focus(), 150);
    }

    checkDeptAuthentication();

    // ★ 病院共有フォルダおよび新規環境用: 各部署の公認スタッフマスター＆トグル設定（初期状態自動復元用）
    const DEFAULT_STAFF_MASTERS = {"master":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":true,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":false,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":false,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"スタッフ 41","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"スタッフ 42","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"スタッフ 43","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"スタッフ 44","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":false,"floor":"","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":46,"name":"スタッフ 46","isUnused":false,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":47,"name":"スタッフ 47","isUnused":false,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":48,"name":"スタッフ 48","isUnused":false,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":49,"name":"スタッフ 49","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":50,"name":"スタッフ 50","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":51,"name":"スタッフ 51","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":52,"name":"スタッフ 52","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":53,"name":"スタッフ 53","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":54,"name":"スタッフ 54","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":55,"name":"スタッフ 55","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":56,"name":"スタッフ 56","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":57,"name":"スタッフ 57","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":58,"name":"スタッフ 58","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":59,"name":"スタッフ 59","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":60,"name":"スタッフ 60","isUnused":true,"floor":"","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"1f":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":true,"isChief":false,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":false,"floor":"1F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":false,"floor":"1F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":false,"floor":"1F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":false,"floor":"1F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":false,"floor":"1F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":false,"floor":"1F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"スタッフ 41","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"スタッフ 42","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"スタッフ 43","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"スタッフ 44","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":46,"name":"スタッフ 46","isUnused":false,"floor":"1F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":47,"name":"スタッフ 47","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":48,"name":"スタッフ 48","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":49,"name":"スタッフ 49","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":50,"name":"スタッフ 50","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":51,"name":"スタッフ 51","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":52,"name":"スタッフ 52","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":53,"name":"スタッフ 53","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":54,"name":"スタッフ 54","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":55,"name":"スタッフ 55","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":56,"name":"スタッフ 56","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":57,"name":"スタッフ 57","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":58,"name":"スタッフ 58","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":59,"name":"スタッフ 59","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":60,"name":"スタッフ 60","isUnused":true,"floor":"1F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"2f":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":false,"floor":"2F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":false,"floor":"2F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":false,"floor":"2F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":false,"floor":"2F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":false,"floor":"2F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":false,"floor":"2F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"スタッフ 41","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"スタッフ 42","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"スタッフ 43","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"スタッフ 44","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":46,"name":"スタッフ 46","isUnused":false,"floor":"2F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":47,"name":"スタッフ 47","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":48,"name":"スタッフ 48","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":49,"name":"スタッフ 49","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":50,"name":"スタッフ 50","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":51,"name":"スタッフ 51","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":52,"name":"スタッフ 52","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":53,"name":"スタッフ 53","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":54,"name":"スタッフ 54","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":55,"name":"スタッフ 55","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":56,"name":"スタッフ 56","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":57,"name":"スタッフ 57","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":58,"name":"スタッフ 58","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":59,"name":"スタッフ 59","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":60,"name":"スタッフ 60","isUnused":true,"floor":"2F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"3f":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"3F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"3F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"3F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"3F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":true,"isChief":false,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":false,"floor":"3F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":false,"floor":"3F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":false,"floor":"3F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":false,"floor":"3F","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":false,"floor":"3F","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":false,"floor":"3F","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"スタッフ 41","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"スタッフ 42","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"スタッフ 43","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"スタッフ 44","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":46,"name":"スタッフ 46","isUnused":false,"floor":"3F","section":"OT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":47,"name":"スタッフ 47","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":48,"name":"スタッフ 48","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":49,"name":"スタッフ 49","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":50,"name":"スタッフ 50","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":51,"name":"スタッフ 51","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":52,"name":"スタッフ 52","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":53,"name":"スタッフ 53","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":54,"name":"スタッフ 54","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":55,"name":"スタッフ 55","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":56,"name":"スタッフ 56","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":57,"name":"スタッフ 57","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":58,"name":"スタッフ 58","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":59,"name":"スタッフ 59","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":60,"name":"スタッフ 60","isUnused":true,"floor":"3F","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"south":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":true,"isChief":false,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"南","section":"PT 2","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"南","section":"PT 2","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"南","section":"PT 2","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"南","section":"PT 2","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"南","section":"PT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":false,"floor":"南","section":"PT 3","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":false,"floor":"南","section":"PT 3","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":false,"floor":"南","section":"PT 3","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":false,"floor":"南","section":"PT 3","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":false,"floor":"南","section":"PT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":false,"floor":"南","section":"OT 2","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"スタッフ 41","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"スタッフ 42","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"スタッフ 43","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"スタッフ 44","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":46,"name":"スタッフ 46","isUnused":false,"floor":"南","section":"OT 3","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":47,"name":"スタッフ 47","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":48,"name":"スタッフ 48","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":49,"name":"スタッフ 49","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":50,"name":"スタッフ 50","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":51,"name":"スタッフ 51","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":52,"name":"スタッフ 52","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":53,"name":"スタッフ 53","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":54,"name":"スタッフ 54","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":55,"name":"スタッフ 55","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":56,"name":"スタッフ 56","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":57,"name":"スタッフ 57","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":58,"name":"スタッフ 58","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":59,"name":"スタッフ 59","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":60,"name":"スタッフ 60","isUnused":true,"floor":"南","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"st":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"1F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"1F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"スタッフ 05","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"スタッフ 06","isUnused":false,"floor":"2F","section":"PT A","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"スタッフ 07","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":true,"noEve":true,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"スタッフ 08","isUnused":false,"floor":"2F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"スタッフ 09","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"スタッフ 10","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"スタッフ 11","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"スタッフ 12","isUnused":false,"floor":"3F","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":true,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"スタッフ 13","isUnused":false,"floor":"南","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"スタッフ 14","isUnused":false,"floor":"南","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"スタッフ 15","isUnused":false,"floor":"南","section":"PT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"スタッフ 16","isUnused":false,"floor":"南","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":true,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"スタッフ 17","isUnused":true,"floor":"","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"スタッフ 18","isUnused":true,"floor":"","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"スタッフ 19","isUnused":true,"floor":"","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"スタッフ 20","isUnused":true,"floor":"","section":"PT B","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"スタッフ 21","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"スタッフ 22","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"スタッフ 23","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"スタッフ 24","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"スタッフ 25","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":true,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"スタッフ 26","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"スタッフ 27","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"スタッフ 28","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"スタッフ 29","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"スタッフ 30","isUnused":true,"floor":"","section":"PT B","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"スタッフ 31","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":true,"floor":"","section":"OT A","can8":false,"noEarly":false,"noLate":false,"noEve":true,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}],"life":[{"id":1,"name":"スタッフ 01","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"管理","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":2,"name":"スタッフ 02","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"管理","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":3,"name":"スタッフ 03","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"管理","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":4,"name":"スタッフ 04","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"管理","haSection":"","jobTitle":"","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":5,"name":"訪問スタッフ 05","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":true,"isSubChief":false,"isHalf":true,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":6,"name":"訪問スタッフ 06","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":true,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":7,"name":"訪問スタッフ 07","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":8,"name":"訪問スタッフ 08","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":true,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":9,"name":"訪問スタッフ 09","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":10,"name":"訪問スタッフ 10","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":true,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":11,"name":"訪問スタッフ 11","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":12,"name":"訪問スタッフ 12","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":13,"name":"訪問スタッフ 13","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":14,"name":"訪問スタッフ 14","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"PT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":15,"name":"訪問スタッフ 15","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"OT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":16,"name":"訪問スタッフ 16","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"OT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":17,"name":"訪問スタッフ 17","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"OT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":18,"name":"訪問スタッフ 18","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"OT","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":19,"name":"訪問スタッフ 19","isUnused":false,"floor":"生活期","section":"","can8":true,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"訪問","haSection":"","jobTitle":"ST","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":20,"name":"通所スタッフ 20","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"通所","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":21,"name":"通所スタッフ 21","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"通所","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":22,"name":"通所スタッフ 22","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"通所","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":23,"name":"通所スタッフ 23","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"通所","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":24,"name":"ハーフ1","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ1","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":25,"name":"ハーフ2","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ2","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":26,"name":"ハーフ3","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ3","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":27,"name":"ハーフ南","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ4","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":28,"name":"クラーク","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"Cl1","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":29,"name":"クラーク2","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"Cl1","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":30,"name":"通所トレ","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"Cl2","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":31,"name":"通所トレ2","isUnused":false,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"Cl2","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":32,"name":"スタッフ 32","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":33,"name":"スタッフ 33","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":34,"name":"スタッフ 34","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":35,"name":"スタッフ 35","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":36,"name":"スタッフ 36","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":37,"name":"スタッフ 37","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":38,"name":"スタッフ 38","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":39,"name":"スタッフ 39","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":40,"name":"スタッフ 40","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":41,"name":"ハ1 スタッフ","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ1","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":42,"name":"ハ2 スタッフ","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ2","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":43,"name":"ハ3 スタッフ","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ3","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":44,"name":"ハ4 スタッフ","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"ハ4","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""},{"id":45,"name":"スタッフ 45","isUnused":true,"floor":"生活期","section":"","can8":false,"noEarly":false,"noLate":false,"noEve":false,"canSched":false,"isSectionChief":false,"isChief":false,"isSubChief":false,"isHalf":false,"isZeroCount":false,"isFirstYear":false,"lifeSection":"","haSection":"","jobTitle":"","isFullTime":false,"allow6Consec":false,"isSatSunOff":false,"isSunOff":false,"prevName":""}]};

    // ==========================================
    // ★ 部署別設定 (APP_CONFIG) に対応したストレージキー動的生成 & ST/生活期モード判定
    // ==========================================
    const appConfig = window.APP_CONFIG || { deptId: 'master', deptName: 'マスター統括', password: '' };
    const isST = !!appConfig.isST || (appConfig.deptId === 'st');
    const isMaster = (appConfig.deptId === 'master');
    const isPublicWeb = (window.location.hostname.includes('vercel.app') || window.location.hostname.includes('github.io'));
    // ★ ユーザー指示: マスターテーブルは全階ターム連動集約、単一フロア（各病棟）はマスターのターム選択に一切影響されない完全独立保持！
    const shouldSyncGlobalTerm = isMaster;
    const isLife = !!appConfig.isLife || (appConfig.deptId === 'life' || appConfig.deptId === 'life_admin');
    const isSouth = (appConfig.floor === '南' || appConfig.deptId === 'south');
    const currentFloor = appConfig.floor || (appConfig.deptId === '1f' ? '1F' : (appConfig.deptId === '2f' ? '2F' : (appConfig.deptId === '3f' ? '3F' : (appConfig.deptId === 'south' ? '南' : (isLife ? '生活期' : '')))));
    const deptPrefix = appConfig.deptId ? `${appConfig.deptId}_` : '';
    // ★ スタッフ数上限: STは36名、生活期は45名（46人目以降不要）、通常病棟POは60名
    const NUM_STAFF = isST ? 36 : (isLife ? 45 : 60);
    let NUM_DAYS = 28;
    const WEEKDAYS = ['月', '火', '水', '木', '金', '土', '日'];
    const STORAGE_KEY_PREFIX = `shift_schedule_${deptPrefix}term_`;
    const STORAGE_KEY_GLOBAL_CURRENT_TERM = 'shift_schedule_global_active_term_start_date';
    const STORAGE_KEY_LAST_ACTIVE = `shift_schedule_${deptPrefix}last_active_start_date`;
    const STORAGE_KEY_SAVED_TERMS = `shift_schedule_${deptPrefix}saved_terms`;
    const STORAGE_KEY_STAFF_MASTER = `shift_schedule_${deptPrefix}staff_master`;

    let staffList = [];
    let currentSelectedSymbol = '休';
    let lastSolveResult = null;
    let lastScheduler = null;
    let currentWorkingStartDate = '2026-04-01';
    let autoAssignedRefKeys = new Set(); // "s,d" 自動配分されたリフセル（通常文字・編集自由扱い）
    let autoAssignedStaffIds = new Set(); // 自動配分対象となったスタッフID（誤消去検知用）

    // ★ 初期プレースホルダー（仮名・ダミーテスト名）判定関数
    // 通常の「スタッフ 01...」だけでなく、生活期の「訪問スタッフ」「通所スタッフ」「ハーフ」「クラーク」、テスト文字「あ」「い」「う」「a」「b」等も初期プレースホルダーと判定
    function isPlaceholderStaffName(name) {
        if (!name || typeof name !== 'string') return true;
        const t = name.trim();
        if (!t) return true;
        if (t === 'a' || t === 'b' || t === 'c' || t === 'あ' || t === 'い' || t === 'う' || t === 'テスト') return true;
        if (t.startsWith('スタッフ') || t.startsWith('訪問スタッフ') || t.startsWith('通所スタッフ')) return true;
        if (t.startsWith('ハーフ') || t.startsWith('ハ1') || t.startsWith('ハ2') || t.startsWith('ハ3') || t.startsWith('ハ4')) return true;
        if (t.startsWith('クラーク') || t.startsWith('通所トレ')) return true;
        return false;
    }

    // ★ 日別出勤増減枠のデフォルト生成（STテーブルおよび生活期・通所は全稼働日均一のため全日0、通常病棟POは土日祝日-2・平日0）
    function createDefaultDayOffsets(dates) {
        if (isST || isLife) {
            return new Array(NUM_DAYS).fill(0);
        }
        const curDates = dates || (typeof getTermInfo === 'function' ? getTermInfo().dates : null);
        const arr = new Array(NUM_DAYS).fill(0);
        if (!curDates || !Array.isArray(curDates)) return arr;
        for (let d = 0; d < NUM_DAYS; d++) {
            const dObj = curDates[d];
            if (dObj) {
                const isWeekendOrHol = dObj.isSun || dObj.isSat || 
                                       dObj.wIdx === 5 || dObj.wIdx === 6 || 
                                       dObj.weekday === '土' || dObj.weekday === '日' || 
                                       dObj.isHoliday || dObj.isHol;
                if (isWeekendOrHol) {
                    arr[d] = -2;
                }
            }
        }
        return arr;
    }

    let dayOffsets = new Array(NUM_DAYS).fill(0); // 日別出勤増減枠（STは全日0、通常POは初期化時に土日祝日-2を適用）
    let dayOffsetReasons = new Array(NUM_DAYS).fill(''); // ★ ver.39.0: 「①補正設定」ページの日別補正理由メモ
    let lifeVisitOffsets = new Array(NUM_DAYS).fill(0); // ★ ver.40.1: 生活期 訪問用 補正値
    let lifeVisitOffsetReasons = new Array(NUM_DAYS).fill(''); // ★ ver.40.1: 生活期 訪問用 補正理由
    let lifeDaycareOffsets = new Array(NUM_DAYS).fill(0); // ★ ver.40.1: 生活期 通所用 補正値
    let lifeDaycareOffsetReasons = new Array(NUM_DAYS).fill(''); // ★ ver.40.1: 生活期 通所用 補正理由

    // ★ Web Audio API による心地よい短い「ポン♪」通知音の再生
    function playNotificationSound() {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();
            
            // 主音（ポン）
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.type = 'sine';
            const now = ctx.currentTime;
            osc.frequency.setValueAtTime(880, now); // ラ(A5)
            osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.15); // レ(D5)へスッと抜ける

            gain.gain.setValueAtTime(0.35, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

            osc.start(now);
            osc.stop(now + 0.15);
        } catch (e) {
            // 音声非対応環境では静かにスキップ
        }
    }

    // スタッフデータの初期化（60名枠、ST時は初期16名、通常は48名運用）
    function initStaffData() {
        staffList = [];
        const deptKey = (appConfig.deptId || (isST ? 'st' : (isLife ? 'life' : (isMaster ? 'master' : (currentFloor ? currentFloor.toLowerCase() : 'master'))))).toLowerCase();
        const defaultMaster = (typeof DEFAULT_STAFF_MASTERS !== 'undefined') ? DEFAULT_STAFF_MASTERS[deptKey] : null;

        if (defaultMaster && Array.isArray(defaultMaster) && defaultMaster.length > 0) {
            for (let i = 1; i <= NUM_STAFF; i++) {
                const ms = defaultMaster[i - 1] || {};
                staffList.push({
                    id: i,
                    name: ms.name || (isST ? `ST ${String(i).padStart(2, '0')}` : `スタッフ ${String(i).padStart(2, '0')}`),
                    isUnused: ms.isUnused !== undefined ? !!ms.isUnused : (isST ? (i > 16) : (isLife ? false : (i > 48))),
                    floor: ms.floor !== undefined ? ms.floor : (currentFloor || ''),
                    section: ms.section || '',
                    can8: ms.can8 !== undefined ? !!ms.can8 : false,
                    noEarly: ms.noEarly !== undefined ? !!ms.noEarly : false,
                    noLate: ms.noLate !== undefined ? !!ms.noLate : (isST ? true : false),
                    noEve: ms.noEve !== undefined ? !!ms.noEve : (isST ? true : false),
                    canSched: ms.canSched !== undefined ? !!ms.canSched : (i <= 8),
                    isSectionChief: ms.isSectionChief !== undefined ? !!ms.isSectionChief : false,
                    isChief: ms.isChief !== undefined ? !!ms.isChief : false,
                    isSubChief: ms.isSubChief !== undefined ? !!ms.isSubChief : false,
                    isHalf: ms.isHalf !== undefined ? !!ms.isHalf : false,
                    isZeroCount: ms.isZeroCount !== undefined ? !!ms.isZeroCount : false,
                    isFirstYear: ms.isFirstYear !== undefined ? !!ms.isFirstYear : false,
                    lifeSection: ms.lifeSection || '',
                    haSection: ms.haSection || '',
                    jobTitle: ms.jobTitle || '',
                    isFullTime: ms.isFullTime !== undefined ? !!ms.isFullTime : false,
                    allow6Consec: ms.allow6Consec !== undefined ? !!ms.allow6Consec : false,
                    isSatSunOff: ms.isSatSunOff !== undefined ? !!ms.isSatSunOff : false,
                    isSunOff: ms.isSunOff !== undefined ? !!ms.isSunOff : false,
                    prevName: ms.prevName || '',
                    remarks: '',
                    prevDays: new Array(7).fill(''),
                    days: new Array(NUM_DAYS).fill('')
                });
            }
            return;
        }

        // フォールバック（マスター未定義時）
        for (let i = 1; i <= NUM_STAFF; i++) {
            if (isST) {
                const floor = (i <= 4) ? '1F' : ((i <= 8) ? '2F' : ((i <= 12) ? '3F' : ((i <= 16) ? '南' : '')));
                const canSched = (i === 1 || i === 2 || i === 5 || i === 6 || i === 9 || i === 10 || i === 13 || i === 14);
                const isSectionChief = (i === 1);
                const isSubChief = (i === 5 || i === 9 || i === 13);
                const isFullTime = (i === 3 || i === 8 || i === 12 || i === 16);
                staffList.push({
                    id: i,
                    name: `ST ${String(i).padStart(2, '0')}`,
                    isUnused: (i > 16),
                    floor: floor,
                    section: '',
                    can8: false,
                    noEarly: false,
                    noLate: true,
                    noEve: true,
                    canSched: canSched,
                    isSectionChief: isSectionChief,
                    isChief: false,
                    isSubChief: isSubChief,
                    isHalf: false,
                    isZeroCount: false,
                    isFirstYear: false,
                    lifeSection: '',
                    haSection: '',
                    jobTitle: '',
                    isFullTime: isFullTime,
                    allow6Consec: false,
                    isSatSunOff: false,
                    isSunOff: false,
                    prevName: '',
                    remarks: '',
                    prevDays: new Array(7).fill(''),
                    days: new Array(NUM_DAYS).fill('')
                });
            } else {
                const defaultStaffName = `スタッフ ${String(i).padStart(2, '0')}`;
                staffList.push({
                    id: i,
                    name: defaultStaffName,
                    isUnused: (isLife ? false : (i > 48)),
                    floor: currentFloor || '',
                    section: '',
                    can8: (isSouth 
                        ? ((i >= 5 && i <= 9) || (i >= 27 && i <= 31)) 
                        : ((i >= 2 && i <= 6) || (i >= 15 && i <= 19) || (i >= 28 && i <= 32) || (i >= 39 && i <= 43))),
                    noEarly: false,
                    noLate: false,
                    noEve: false,
                    canSched: (i <= 8),
                    isSectionChief: (i === 1),
                    isChief: (i === 2 || i === 3),
                    isSubChief: (i === 4 || i === 5),
                    isHalf: false,
                    isZeroCount: false,
                    isFirstYear: false,
                    lifeSection: '',
                    haSection: '',
                    jobTitle: '',
                    isFullTime: (i <= 10),
                    allow6Consec: false,
                    isSatSunOff: false,
                    isSunOff: false,
                    prevName: '',
                    remarks: '',
                    prevDays: new Array(7).fill(''),
                    days: new Array(NUM_DAYS).fill('')
                });
            }
        }
    }


    // ==========================================
    // ★ クラウド自動保存 ＆ 別PC間リアルタイム同期エンジン
    // ==========================================
    let isCloudInitialSyncDone = false;
    let isRestoringFromCloud = false;
    let cloudSyncTimer = null;
    let lastCloudUpdatedAt = null;
    let isCloudSyncInFlight = false;
    let pendingCloudResave = false;

    function setCloudStatusBadge(mode, customText) {
        const badgeText = document.getElementById('autoSaveStatusText');
        const badge = document.getElementById('autoSaveStatusBadge');
        const dot = document.getElementById('autoSaveStatusDot');
        if (!badgeText) return;

        const nowStr = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        if (mode === 'syncing') {
            badgeText.textContent = customText || `🔄 院内保存中... (${nowStr})`;
            if (badge) { badge.style.background = '#eff6ff'; badge.style.color = '#1d4ed8'; badge.style.borderColor = '#93c5fd'; }
            if (dot) dot.style.background = '#3b82f6';
        } else if (mode === 'synced') {
            badgeText.textContent = customText || `🟢 院内保存済み (${nowStr})`;
            if (badge) { badge.style.background = '#ecfdf5'; badge.style.color = '#047857'; badge.style.borderColor = '#a7f3d0'; }
            if (dot) dot.style.background = '#10b981';
        } else {
            badgeText.textContent = customText || `🟢 院内保存済み (${nowStr})`;
            if (badge) { badge.style.background = '#ecfdf5'; badge.style.color = '#047857'; badge.style.borderColor = '#a7f3d0'; }
            if (dot) dot.style.background = '#10b981';
        }
    }

    function updateSaveStatusUI(savedDate) {
        const timeStr = (savedDate || new Date()).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setCloudStatusBadge('synced', `🟢 自動保存済み (${timeStr})`);
        if (isCloudInitialSyncDone && !isRestoringFromCloud) {
            scheduleCloudSync();
        }
    }

    function scheduleCloudSync(delayMs = 400) {
        if (isRestoringFromCloud) return;
        setCloudStatusBadge('syncing', '☁️ 自動保存中...');
        if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
        cloudSyncTimer = setTimeout(() => {
            pushStateToCloud(false);
        }, delayMs);
    }

    async function pushStateToCloud(includeAllLocalTerms = false) {
        if (!isCloudInitialSyncDone) return;
        if (isRestoringFromCloud) return;
        if (isCloudSyncInFlight) {
            pendingCloudResave = true;
            return;
        }
        isCloudSyncInFlight = true;
        try {
            const deptId = (appConfig && appConfig.deptId) ? appConfig.deptId : 'master';
            const masterRaw = localStorage.getItem(STORAGE_KEY_STAFF_MASTER);
            const staffMaster = masterRaw ? JSON.parse(masterRaw) : null;
            const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
            const curTermRaw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${curDate}`);
            const curTermData = curTermRaw ? JSON.parse(curTermRaw) : null;
            const savedTerms = getSavedTerms();

            // ★ 安全ガード: ローカルのデータが完全な初期デフォルト（全員スタッフ01、トグル空、勤務表も空）の場合、クラウドへ空プッシュして既存データを破壊することを防止！
            if (Array.isArray(staffMaster)) {
                const isAllDefault = staffMaster.every((s, i) => (!s.name || s.name === `スタッフ ${String(i+1).padStart(2,'0')}`) && !s.can8 && !s.isChief && !s.isHalf);
                const hasAnyShift = curTermData && ((curTermData.outputGrid && curTermData.outputGrid.length > 0) || (curTermData.staffList && curTermData.staffList.some(s => s.days && s.days.some(d => d))));
                if (isAllDefault && !hasAnyShift && !includeAllLocalTerms) {
                    console.warn('クラウド保存スキップ: 有意なデータが未入力（初期デフォルト値）のためクラウド上書きを防止しました');
                    return;
                }
            }

            let fullTermsMap = null;
            if (includeAllLocalTerms) {
                fullTermsMap = {};
                savedTerms.forEach(tDate => {
                    const tRaw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${tDate}`);
                    if (tRaw) {
                        try { fullTermsMap[tDate] = JSON.parse(tRaw); } catch (e) {}
                    }
                });
            }

            const resp = await fetch('/api/cloud_sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    deptId,
                    staffMaster,
                    lastActiveDate: curDate,
                    savedTerms,
                    termDate: curDate,
                    termData: curTermData,
                    fullTermsMap
                })
            });

            if (resp.ok) {
                const resJson = await resp.json();
                if (resJson && resJson.ok) {
                    lastCloudUpdatedAt = resJson.updatedAt;
                    setCloudStatusBadge('synced');
                } else {
                    setCloudStatusBadge('local');
                }
            } else {
                setCloudStatusBadge('local');
            }
        } catch (err) {
            setCloudStatusBadge('local');
        } finally {
            isCloudSyncInFlight = false;
            if (pendingCloudResave) {
                pendingCloudResave = false;
                scheduleCloudSync();
            }
        }
    }

    async function pullStateFromCloud(isInitialBoot = false, showToastMsg = false) {
        if (typeof window !== 'undefined' && window.location && window.location.protocol === 'file:') {
            if (isMaster) renderMasterIntegrationView();
            return false;
        }
        try {
            const deptId = (appConfig && appConfig.deptId) ? appConfig.deptId : 'master';
            setCloudStatusBadge('syncing', '☁️ クラウド同期中...');

            // ★ マスターテーブルの場合: 全病棟(1f, 2f, 3f, south, st)の最新クラウドデータも一括取得してLocalStorageを最新化！
            if (isMaster) {
                const subDepts = ['1f', '2f', '3f', 'south', 'st', 'life'];
                await Promise.allSettled(subDepts.map(async subId => {
                    try {
                        const r = await fetch(`/api/cloud_sync?deptId=${encodeURIComponent(subId)}&t=${Date.now()}`, { cache: 'no-store' });
                        if (!r.ok) return;
                        const j = await r.json();
                        const subCloud = j && (j.cloudState || j.data);
                        if (subCloud && subCloud.terms && typeof subCloud.terms === 'object') {
                            Object.keys(subCloud.terms).forEach(tDate => {
                                if (subCloud.terms[tDate]) {
                                    window.localStorage.setItem(`shift_schedule_${subId}_term_${tDate}`, JSON.stringify(subCloud.terms[tDate]));
                                }
                            });
                        }
                        if (subCloud && Array.isArray(subCloud.staffMaster) && subCloud.staffMaster.length > 0) {
                            window.localStorage.setItem(`shift_schedule_${subId}_staff_master`, JSON.stringify(subCloud.staffMaster));
                        }
                    } catch (e) {
                        // オフラインまたは通信失敗時はローカルキャッシュをそのまま維持
                    }
                }));
            } else {
                // ★ 各病棟・ST・生活期テーブルの場合:
                // リフ消化一覧の全館横断（病棟異動者カウント）および前ターム直近7日実績のマスター最終修正参照のため、
                // 他部署の最新サーバーデータも並列でローカルキャッシュへ最新化！
                const otherDepts = ['1f', '2f', '3f', 'south', 'st', 'life'].filter(id => id !== deptId);
                await Promise.allSettled(otherDepts.map(async subId => {
                    try {
                        const r = await fetch(`/api/cloud_sync?deptId=${encodeURIComponent(subId)}&t=${Date.now()}`, { cache: 'no-store' });
                        if (!r.ok) return;
                        const j = await r.json();
                        const subCloud = j && (j.cloudState || j.data);
                        if (!subCloud) return;
                        if (subCloud.staffMaster && Array.isArray(subCloud.staffMaster) && subCloud.staffMaster.length > 0) {
                            try { window.localStorage.setItem(`shift_schedule_${subId}_staff_master`, JSON.stringify(subCloud.staffMaster)); } catch (e) {}
                        }
                        if (subCloud.terms && typeof subCloud.terms === 'object') {
                            Object.keys(subCloud.terms).forEach(tDate => {
                                if (subCloud.terms[tDate]) {
                                    window.localStorage.setItem(`shift_schedule_${subId}_term_${tDate}`, JSON.stringify(subCloud.terms[tDate]));
                                }
                            });
                        }
                    } catch (e) {}
                }));
                if (!isST && currentFloor) {
                    loadLinkedSTData(currentWorkingStartDate);
                    loadLinkedLifeData(currentWorkingStartDate);
                }
            }

            const resp = await fetch(`/api/cloud_sync?deptId=${encodeURIComponent(deptId)}&t=${Date.now()}`, {
                method: 'GET',
                cache: 'no-store'
            });

            if (!resp.ok) {
                isCloudInitialSyncDone = true;
                setCloudStatusBadge('local');
                if (isMaster) renderMasterIntegrationView();
                return false;
            }

            const resJson = await resp.json();
            if (!resJson || !resJson.ok) {
                isCloudInitialSyncDone = true;
                setCloudStatusBadge('local');
                if (isMaster) renderMasterIntegrationView();
                return false;
            }

            // クラウド上にまだファイル自体が存在しない場合:
            // 空の初期値であればクラウドへ送信せず、有意なデータが存在する場合のみ初期保存
            if (!resJson.exists) {
                isCloudInitialSyncDone = true;
                const localMasterRaw = window.localStorage.getItem(STORAGE_KEY_STAFF_MASTER);
                let hasMeaningfulData = false;
                if (localMasterRaw) {
                    try {
                        const lList = JSON.parse(localMasterRaw);
                        hasMeaningfulData = lList.some(s => s.name && !isPlaceholderStaffName(s.name) || s.can8 || s.isChief || s.isHalf || s.section);
                    } catch (e) {}
                }
                if (hasMeaningfulData) {
                    await pushStateToCloud(true);
                }
                if (isMaster) renderMasterIntegrationView();
                return true;
            }
            if (!resJson.cloudState) {
                isCloudInitialSyncDone = true;
                setCloudStatusBadge('local');
                if (isMaster) renderMasterIntegrationView();
                return false;
            }

            const cloud = resJson.cloudState;
            lastCloudUpdatedAt = cloud.updatedAt || null;

            isRestoringFromCloud = true;
            try {
                // 1. スタッフマスター（全トグル・役職・所属・氏名・備考）のクラウド同期判定
                // ★ ユーザー編集名の絶対保護ルール:
                // - ローカルに個別入力された氏名やトグルが存在する場合、クラウド側の初期デフォルト（「スタッフ 01...」）で絶対に上書き破壊しない！
                // - クラウド側に有意なカスタマイズが存在し、ローカルが初期デフォルトの場合はクラウドを適用。
                // - 双方にカスタマイズがある場合、手動更新(showToastMsg)時はクラウド優先、起動時はローカル編集を保持しつつ未設定項目を補完。
                const localMasterRaw = window.localStorage.getItem(STORAGE_KEY_STAFF_MASTER);
                let localMasterList = null;
                let isLocalCustomized = false;
                if (localMasterRaw) {
                    try {
                        localMasterList = JSON.parse(localMasterRaw);
                        if (Array.isArray(localMasterList) && localMasterList.length > 0) {
                            isLocalCustomized = localMasterList.some((s, i) => {
                                if (!s) return false;
                                const hasCustomName = s.name && !isPlaceholderStaffName(s.name);
                                const hasToggle = !!(s.can8 || s.isChief || s.isSubChief || s.isSectionChief || s.isHalf || s.isFirstYear || s.isFullTime || s.allow6Consec || s.isSatSunOff || s.isSunOff || s.noEarly || s.noLate || s.noEve || s.canSched || s.isUnused || s.floor || s.section || s.jobTitle);
                                return hasCustomName || hasToggle;
                            });
                        }
                    } catch (e) {
                        localMasterList = null;
                    }
                }

                let isCloudCustomized = false;
                if (Array.isArray(cloud.staffMaster) && cloud.staffMaster.length > 0) {
                    isCloudCustomized = cloud.staffMaster.some((s, i) => {
                        if (!s) return false;
                        const hasCustomName = s.name && !isPlaceholderStaffName(s.name);
                        const hasToggle = !!(s.can8 || s.isChief || s.isSubChief || s.isSectionChief || s.isHalf || s.isFirstYear || s.isFullTime || s.allow6Consec || s.isSatSunOff || s.isSunOff || s.noEarly || s.noLate || s.noEve || s.canSched || s.isUnused || s.floor || s.section || s.jobTitle);
                        return hasCustomName || hasToggle;
                    });
                }

                // ★ 完全同期モード: クラウド／サーバー側（data/dept_*.json）に有意なスタッフ名が存在する場合、
                // ローカルストレージの古いキャッシュ（テストゴミやプレースホルダー）を問答無用で完全上書きし、一発で同期を完了する！
                const cloudValidNames = Array.isArray(cloud.staffMaster) ? cloud.staffMaster.filter(s => s && s.name && !isPlaceholderStaffName(s.name)) : [];
                const localValidNames = Array.isArray(localMasterList) ? localMasterList.filter(s => s && s.name && !isPlaceholderStaffName(s.name)) : [];

                let shouldApplyMaster = false;
                let shouldPushLocalMaster = false;
                const localMasterTs = new Date(window.localStorage.getItem(`${STORAGE_KEY_STAFF_MASTER}_updatedAt`) || 0).getTime();
                const cloudMasterTs = new Date(cloud.updatedAt || 0).getTime();

                if (cloudValidNames.length > 0) {
                    // サーバー側に正規の実名が存在する場合:
                    // 1) サーバー側の実名数がローカルより多い、またはローカルに実名がほとんどない場合はサーバーを100%完全適用
                    // 2) 実名数が同じ場合、手動同期でなくローカル更新日時の方が新しければローカルの最新トグル変更を保護してサーバーへ書き戻す（ver.37.7）
                    if (cloudValidNames.length > localValidNames.length || localValidNames.length <= 3) {
                        shouldApplyMaster = true;
                    } else if (cloudValidNames.length === localValidNames.length) {
                        if (!showToastMsg && localMasterTs > 0 && localMasterTs > cloudMasterTs && Array.isArray(localMasterList)) {
                            applyMasterArrayToStaffList(localMasterList);
                            shouldApplyMaster = false;
                            shouldPushLocalMaster = true;
                        } else {
                            shouldApplyMaster = true;
                        }
                    } else {
                        // ローカル側にも多数の実名がある場合のみマージ
                        cloud.staffMaster.forEach((cs, idx) => {
                            if (localMasterList && localMasterList[idx] && cs) {
                                const lName = localMasterList[idx].name;
                                if (isPlaceholderStaffName(lName) && !isPlaceholderStaffName(cs.name)) {
                                    localMasterList[idx].name = cs.name;
                                }
                            }
                        });
                        window.localStorage.setItem(STORAGE_KEY_STAFF_MASTER, JSON.stringify(localMasterList));
                        applyMasterArrayToStaffList(localMasterList);
                        shouldApplyMaster = false;
                    }
                } else if (!localMasterRaw || !isLocalCustomized) {
                    if (Array.isArray(cloud.staffMaster) && cloud.staffMaster.length > 0) {
                        shouldApplyMaster = true;
                    }
                } else if (showToastMsg) {
                    if (isCloudCustomized) {
                        shouldApplyMaster = true;
                    }
                }

                if (shouldApplyMaster && Array.isArray(cloud.staffMaster) && cloud.staffMaster.length > 0) {
                    window.localStorage.setItem(STORAGE_KEY_STAFF_MASTER, JSON.stringify(cloud.staffMaster));
                    if (cloud.updatedAt) {
                        window.localStorage.setItem(`${STORAGE_KEY_STAFF_MASTER}_updatedAt`, cloud.updatedAt);
                    }
                    applyMasterArrayToStaffList(cloud.staffMaster);
                } else if (shouldPushLocalMaster && typeof scheduleCloudSync === 'function') {
                    setTimeout(() => scheduleCloudSync(50), 100);
                }

                // 2. 全保存タームデータのクラウド同期（ローカル最新編集データおよび白紙化データの絶対保護）
                if (cloud.terms && typeof cloud.terms === 'object') {
                    Object.keys(cloud.terms).forEach(tDate => {
                        if (cloud.terms[tDate]) {
                            const curLocal = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${tDate}`);
                            if (curLocal) {
                                try {
                                    const lT = JSON.parse(curLocal);
                                    const localTime = new Date(lT.updatedAt || 0).getTime();
                                    const cloudTime = new Date(cloud.terms[tDate].updatedAt || 0).getTime();
                                    // ★ マスターテーブルからの遷移時、またはサーバー側の方が新しい場合はサーバー側データを100%最優先適用！
                                    const urlParamsCheck = new URLSearchParams(window.location.search);
                                    const isFromMaster = (urlParamsCheck.get('from') === 'master');
                                    if (!isFromMaster && !showToastMsg && !shouldApplyMaster && localTime > cloudTime) {
                                        return;
                                    }
                                } catch (e) {}
                            }
                            window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${tDate}`, JSON.stringify(cloud.terms[tDate]));
                        }
                    });
                }

                // 3. 保存済みターム一覧の同期
                if (Array.isArray(cloud.savedTerms)) {
                    const sortedTerms = Array.from(new Set(cloud.savedTerms)).sort();
                    window.localStorage.setItem(STORAGE_KEY_SAVED_TERMS, JSON.stringify(sortedTerms));
                }

                // 4. 表示中タームの再読込＆画面反映
                // ★ ユーザー指示: 他テーブルへ遷移した際にクラウドの古い日付でタームが進んだり戻ったりするのを完全遮断！
                const urlTermParam2 = (new URLSearchParams(window.location.search)).get('term');
                const targetTermDate = urlTermParam2 || (shouldSyncGlobalTerm
                    ? (window.localStorage.getItem(STORAGE_KEY_GLOBAL_CURRENT_TERM) || currentWorkingStartDate || (isInitialBoot && cloud.lastActiveDate ? cloud.lastActiveDate : '2026-04-01'))
                    : (window.localStorage.getItem(STORAGE_KEY_LAST_ACTIVE) || currentWorkingStartDate || (isInitialBoot && cloud.lastActiveDate ? cloud.lastActiveDate : '2026-04-01')));

                const matchedTerm = findTermByStartDate(targetTermDate);
                const finalDate = matchedTerm ? matchedTerm.startDate : targetTermDate;

                currentWorkingStartDate = finalDate;
                window.localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, finalDate);
                const dateInput = document.getElementById('termStartDate');
                if (dateInput) dateInput.value = finalDate;
                const termSelect = document.getElementById('termSelect');
                if (termSelect) termSelect.value = finalDate;
                getTermInfo(finalDate); // ★ タームの日数・タイトルを確実に最新化！

                if (window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${finalDate}`)) {
                    loadTermFromStorage(finalDate);
                } else {
                    initNewTerm(finalDate);
                }
                renderSavedTermsSelect();
                if (typeof updateMasterNavLinks === 'function') {
                    updateMasterNavLinks(finalDate);
                }
                // トグル状態および入力テーブルを画面へ確実に反映
                renderInputTable();
            } finally {
                isRestoringFromCloud = false;
                isCloudInitialSyncDone = true;
                if (isMaster) {
                    renderMasterIntegrationView();
                }
            }

            setCloudStatusBadge('synced');
            if (showToastMsg) {
                showToast('💻 院内共有フォルダから最新データを同期しました！');
            }
            return true;
        } catch (err) {
            isRestoringFromCloud = false;
            isCloudInitialSyncDone = true;
            setCloudStatusBadge('local');
            if (isMaster) {
                renderMasterIntegrationView();
            }
            return false;
        }
    }

    function getSavedTerms() {
        try {
            const termSet = new Set();
            // 1. 記録された一覧
            const raw = localStorage.getItem(STORAGE_KEY_SAVED_TERMS);
            if (raw) {
                const arr = JSON.parse(raw);
                if (Array.isArray(arr)) arr.forEach(t => termSet.add(t));
            }
            // 2. localStorage全体の shift_schedule_term_ キーを自動スキャンして取りこぼしを完全防止
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(STORAGE_KEY_PREFIX)) {
                    const datePart = k.replace(STORAGE_KEY_PREFIX, '');
                    if (datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
                        termSet.add(datePart);
                    }
                }
            }
            // 3. 現在日付（未保存でもスロットとして追加）
            const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
            if (curDate && /^\d{4}-\d{2}-\d{2}$/.test(curDate)) {
                termSet.add(curDate);
            }

            // ★ ユーザー指示: 2025年度のタームは不要。2026-04-01以降のタームのみ保持・表示
            const sorted = Array.from(termSet)
                .filter(dStr => dStr >= '2026-04-01')
                .sort();
            localStorage.setItem(STORAGE_KEY_SAVED_TERMS, JSON.stringify(sorted));
            return sorted;
        } catch (e) {
            return [];
        }
    }

    function updateSavedTermsList(startDate) {
        try {
            let terms = getSavedTerms();
            if (!terms.includes(startDate)) {
                terms.push(startDate);
                terms.sort();
                localStorage.setItem(STORAGE_KEY_SAVED_TERMS, JSON.stringify(terms));
            }
            renderSavedTermsSelect();
        } catch (e) {
            console.error(e);
        }
    }

    function renderSavedTermsSelect() {
        const select = document.getElementById('savedTermsSelect');
        if (!select) return;
        const terms = getSavedTerms();
        const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;

        let html = '<option value="" selected>(保存済み期間の呼出)</option>';
        terms.forEach(t => {
            const d = new Date(t + 'T00:00:00');
            const dEnd = new Date(d);
            dEnd.setDate(dEnd.getDate() + 27);
            const mStart = d.getMonth() + 1;
            const dayStart = d.getDate();
            const mEnd = dEnd.getMonth() + 1;
            const dayEnd = dEnd.getDate();
            const isCurrent = (t === curDate);
            const label = `${t} (${mStart}/${dayStart}～${mEnd}/${dayEnd})${isCurrent ? ' 【現在作業中】' : ''}`;
            html += `<option value="${t}">${label}</option>`;
        });
        select.innerHTML = html;
        select.value = ''; // 常に「(保存済み期間の呼出)」を選択状態にしておく（同じ期間でも何度でも再呼出可能に）
    }

    function clearOutputTables() {
        const thead = document.getElementById('outputTableHead');
        const tbody = document.getElementById('outputTableBody');
        const tfoot = document.getElementById('outputTableFoot');
        if (thead) thead.innerHTML = '';
        if (tbody) tbody.innerHTML = `<tr><td colspan="38" style="text-align:center; padding: 40px; color: #94a3b8; font-size: 0.95rem;">💡 勤務表がまだ生成されていません。「希望入力」シートで希望を入力・確認し、【⚡ 勤務表を自動生成する】を実行してください。</td></tr>`;
        if (tfoot) tfoot.innerHTML = '';

        const checkThead = document.getElementById('checkTableHead');
        const checkTbody = document.getElementById('checkTableBody');
        const checkTfoot = document.getElementById('checkTableFoot');
        if (checkThead) checkThead.innerHTML = '';
        if (checkTbody) checkTbody.innerHTML = `<tr><td colspan="38" style="text-align:center; padding: 40px; color: #94a3b8; font-size: 0.95rem;">💡 勤務表がまだ完成していません。「修正作業エリア」で【✨ 特殊勤務を入れる】を実行するとここに完成版が表示されます。</td></tr>`;
        if (checkTfoot) checkTfoot.innerHTML = '';

        if (typeof resetStatsDashboard === 'function') {
            resetStatsDashboard();
        }
    }

    function saveCurrentTermToStorage(explicitDate) {
        try {
            const startDateInput = document.getElementById('termStartDate');
            const startDate = explicitDate || (startDateInput ? startDateInput.value : currentWorkingStartDate);
            if (!startDate) return;

            const stdHolidaySelect = document.getElementById('standardHolidaySelect');
            const stdHolidays = stdHolidaySelect ? parseFloat(stdHolidaySelect.value) : 8.0;

            const activeTabEl = document.querySelector('.tab-panel.active');
            const activeTab = activeTabEl ? activeTabEl.id : 'inputTab';

            const data = {
                startDate: startDate,
                standardHolidays: stdHolidays,
                staffList: staffList.map(s => ({
                    id: s.id,
                    name: s.name,
                    isUnused: !!s.isUnused,
                    floor: s.floor || '',
                    section: s.section || '',
                    can8: !!s.can8,
                    noEarly: !!s.noEarly,
                    noLate: !!s.noLate,
                    noEve: !!s.noEve,
                    canSched: !!s.canSched,
                    isSectionChief: !!s.isSectionChief,
                    isChief: !!(s.chief || s.isChief),
                    isSubChief: !!s.isSubChief,
                    isHalf: !!s.isHalf,
                    isFullTime: !!s.isFullTime,
                    prevName: s.prevName || '',
                    remarks: s.remarks || '',
                    allow6Consec: !!s.allow6Consec,
                    isLongLeave: !!s.isLongLeave,
                isSatSunOff: !!s.isSatSunOff,
                isSunOff: !!s.isSunOff,
                    prevDays: [...s.prevDays],
                    days: [...s.days]
                })),
                outputGrid: (lastSolveResult && lastSolveResult.grid) 
                    ? lastSolveResult.grid.map(row => row.map(c => ({ ...c }))) 
                    : null,
                activeTab: activeTab,
                dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                sectionTeamLeveledRev45: true,
                updatedAt: new Date().toISOString()
            };

            localStorage.setItem(`${STORAGE_KEY_PREFIX}${startDate}`, JSON.stringify(data));
            localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, startDate);

            updateSavedTermsList(startDate);
            saveStaffMaster();
            updateSaveStatusUI(new Date());
            if (typeof scheduleCloudSync === 'function') {
                scheduleCloudSync(50);
            }
        } catch (err) {
            console.error('自動保存に失敗しました:', err);
        }
    }

    function loadTermFromStorage(startDate) {
        try {
            let raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${startDate}`);
            if (!raw) {
                // 旧ストレージキー（病棟プレフィックス導入前）からの自動引き継ぎ救済
                raw = localStorage.getItem(`shift_schedule_term_${startDate}`);
            }
            if (!raw) return false;
            const data = JSON.parse(raw);
            if (!data || !data.staffList) return false;

            // 日付セット & 期間タイトル・NUM_DAYS更新を先に行う
            const targetStart = data.startDate || startDate;
            const dateInput = document.getElementById('termStartDate');
            if (dateInput) dateInput.value = targetStart;
            currentWorkingStartDate = targetStart;
            const term = getTermInfo();


            // ★ ST所属スタッフ連携データの読み込み（病棟テーブル時）
            loadLinkedSTData(targetStart);
            loadLinkedLifeData(targetStart);

            // ★ 別ターム読み込み時に前タームの自動配分リフ追跡メモリを必ずクリア（他タームへの誤警告防止）
            autoAssignedRefKeys.clear();
            autoAssignedStaffIds.clear();

            // 1. 公休日数（第13タームはデフォルト8.5、明示保存があればそれを優先）
            const stdSel = document.getElementById('standardHolidaySelect');
            if (stdSel) {
                const valNum = parseFloat(data.standardHolidays);
                if (valNum === 8.5) stdSel.value = '8.5';
                else if (valNum === 9.0) stdSel.value = '9.0';
                else if (term.isTerm13 && !data.standardHolidays) stdSel.value = '8.5';
                else stdSel.value = '8.0';
            }

            // 2. スタッフのターム固有データ（prevDays, days）および基本属性の復元
            data.staffList.forEach((s, idx) => {
                if (staffList[idx]) {
                    const termName = cleanTextValue(s.name);
                    const curMasterName = staffList[idx].name;
                    if (termName && !isPlaceholderStaffName(termName)) {
                        staffList[idx].name = termName;
                    } else if (curMasterName && !isPlaceholderStaffName(curMasterName)) {
                        // マスター側の実名を優先維持
                    } else {
                        staffList[idx].name = termName || curMasterName;
                    }
                    staffList[idx].isUnused = s.isUnused !== undefined ? !!s.isUnused : (idx >= 48);
                    staffList[idx].floor = s.floor !== undefined ? s.floor : (staffList[idx].floor || '');
                    staffList[idx].section = s.section !== undefined ? s.section : (staffList[idx].section || '');
                    staffList[idx].lifeSection = s.lifeSection !== undefined ? s.lifeSection : (staffList[idx].lifeSection || '');
                    staffList[idx].haSection = s.haSection !== undefined ? s.haSection : (staffList[idx].haSection || '');
                    staffList[idx].jobTitle = s.jobTitle !== undefined ? s.jobTitle : (staffList[idx].jobTitle || '');
                    staffList[idx].can8 = s.can8 !== undefined ? !!s.can8 : staffList[idx].can8;
                    staffList[idx].noEarly = s.noEarly !== undefined ? !!s.noEarly : !!staffList[idx].noEarly;
                    staffList[idx].noLate = s.noLate !== undefined ? !!s.noLate : !!staffList[idx].noLate;
                    staffList[idx].noEve = s.noEve !== undefined ? !!s.noEve : !!staffList[idx].noEve;
                    staffList[idx].canSched = s.canSched !== undefined ? !!s.canSched : staffList[idx].canSched;
                    staffList[idx].isSectionChief = s.isSectionChief !== undefined ? !!s.isSectionChief : !!staffList[idx].isSectionChief;
                    staffList[idx].isChief = s.isChief !== undefined ? !!(s.isChief || s.chief) : !!staffList[idx].isChief;
                    staffList[idx].isSubChief = s.isSubChief !== undefined ? !!s.isSubChief : !!staffList[idx].isSubChief;
                    staffList[idx].isHalf = s.isHalf !== undefined ? !!s.isHalf : !!staffList[idx].isHalf;
                    staffList[idx].isZeroCount = s.isZeroCount !== undefined ? !!s.isZeroCount : !!staffList[idx].isZeroCount;
                    staffList[idx].isFirstYear = s.isFirstYear !== undefined ? !!s.isFirstYear : !!staffList[idx].isFirstYear;
                    staffList[idx].isFullTime = s.isFullTime !== undefined ? !!s.isFullTime : staffList[idx].isFullTime;
                    staffList[idx].prevName = cleanTextValue(s.prevName || '');
                    staffList[idx].remarks = cleanTextValue(s.remarks || '');
                    staffList[idx].allow6Consec = s.allow6Consec !== undefined ? !!s.allow6Consec : !!staffList[idx].allow6Consec;
                    staffList[idx].isLongLeave = s.isLongLeave !== undefined ? !!s.isLongLeave : !!staffList[idx].isLongLeave;
                    staffList[idx].isSatSunOff = s.isSatSunOff !== undefined ? !!s.isSatSunOff : !!staffList[idx].isSatSunOff;
                    staffList[idx].isSunOff = s.isSunOff !== undefined ? !!s.isSunOff : !!staffList[idx].isSunOff;
                    enforceRoleExclusivity(staffList[idx]);

                    let pDays = Array.isArray(s.prevDays) ? s.prevDays.map(v => extractCellSymbol(v)) : [];
                    if (pDays.length < 7) {
                        while (pDays.length < 7) pDays.unshift('');
                    } else if (pDays.length > 7) {
                        pDays = pDays.slice(-7);
                    }
                    staffList[idx].prevDays = pDays;
                    const loadedDays = Array.isArray(s.days) ? s.days.map(v => extractCellSymbol(v)) : [];
                    while (loadedDays.length < NUM_DAYS) loadedDays.push('');
                    staffList[idx].days = loadedDays.slice(0, NUM_DAYS);
                }
            });
            if (staffList.length > NUM_STAFF) {
                staffList = staffList.slice(0, NUM_STAFF);
            }

            // ★ スタッフマスターが存在する場合は、トグル・役職・所属・氏名等のマスター設定を最優先で同期！
            // （※備考 remarks はターム固有情報のため、当該タームの remarks をそのまま維持しマスターからは引き継がない）
            const termRemarks = staffList.map(st => st.remarks || '');
            if (loadStaffMaster()) {
                staffList.forEach((st, idx) => {
                    st.remarks = termRemarks[idx] || '';
                });
            } else {
                // マスター未作成なら現在の状態でマスターを初期保存
                saveStaffMaster();
            }

            // 2.5 日別出勤増減枠（dayOffsets）の復元
            const defaultOffsets = createDefaultDayOffsets(term.dates);
            if (isST || isLife) {
                // ★ ver.39.1: ST・生活期も「①補正設定」で保存した dayOffsets があれば復元し、未保存時のみデフォルト全日0とする
                if (Array.isArray(data.dayOffsets) && data.dayOffsets.length >= 28) {
                    dayOffsets = [...data.dayOffsets];
                    while (dayOffsets.length < NUM_DAYS) dayOffsets.push(0);
                    dayOffsets = dayOffsets.slice(0, NUM_DAYS);
                } else {
                    dayOffsets = new Array(NUM_DAYS).fill(0);
                }
            } else if (Array.isArray(data.dayOffsets) && data.dayOffsets.length >= 28) {
                const hasAnyNonZero = data.dayOffsets.some(v => v !== 0);
                // 古い月曜始まりダミー(d=5,6が土日)のまま水曜始まりタームに保存されてしまった古いデータの自動補正判定:
                // 実際の土日祝(defaultOffsets === -2)の日のうち半分以上が0で、かつ実際の平日に-2が混入している場合はカレンダー整合補正
                let weekendMatchCount = 0;
                let weekendTotalCount = 0;
                let weekdayMinusTwoCount = 0;
                for (let d = 0; d < NUM_DAYS; d++) {
                    if (defaultOffsets[d] === -2) {
                        weekendTotalCount++;
                        if (data.dayOffsets[d] < 0) weekendMatchCount++;
                    } else if (data.dayOffsets[d] === -2) {
                        weekdayMinusTwoCount++;
                    }
                }
                const isStaleMisalignedOffsets = (weekendTotalCount >= 6 && weekendMatchCount <= 2 && weekdayMinusTwoCount >= 4);

                if (!hasAnyNonZero || isStaleMisalignedOffsets) {
                    dayOffsets = [...defaultOffsets];
                } else {
                    dayOffsets = [...data.dayOffsets];
                    while (dayOffsets.length < NUM_DAYS) {
                        dayOffsets.push(defaultOffsets[dayOffsets.length] || 0);
                    }
                    dayOffsets = dayOffsets.slice(0, NUM_DAYS);
                }
            } else {
                dayOffsets = [...defaultOffsets];
            }

            // 2.6 日別補正理由メモ（dayOffsetReasons）および生活期訪問/通所別補正の復元 (ver.40.1)
            if (Array.isArray(data.dayOffsetReasons)) {
                dayOffsetReasons = data.dayOffsetReasons.slice(0, NUM_DAYS).map(v => String(v || ''));
                while (dayOffsetReasons.length < NUM_DAYS) dayOffsetReasons.push('');
            } else {
                dayOffsetReasons = new Array(NUM_DAYS).fill('');
            }
            if (isLife) {
                lifeVisitOffsets = Array.isArray(data.lifeVisitOffsets) ? data.lifeVisitOffsets.slice(0, NUM_DAYS).map(v => Number(v) || 0) : new Array(NUM_DAYS).fill(0);
                while (lifeVisitOffsets.length < NUM_DAYS) lifeVisitOffsets.push(0);
                lifeVisitOffsetReasons = Array.isArray(data.lifeVisitOffsetReasons) ? data.lifeVisitOffsetReasons.slice(0, NUM_DAYS).map(v => String(v || '')) : new Array(NUM_DAYS).fill('');
                while (lifeVisitOffsetReasons.length < NUM_DAYS) lifeVisitOffsetReasons.push('');
                lifeDaycareOffsets = Array.isArray(data.lifeDaycareOffsets) ? data.lifeDaycareOffsets.slice(0, NUM_DAYS).map(v => Number(v) || 0) : new Array(NUM_DAYS).fill(0);
                while (lifeDaycareOffsets.length < NUM_DAYS) lifeDaycareOffsets.push(0);
                lifeDaycareOffsetReasons = Array.isArray(data.lifeDaycareOffsetReasons) ? data.lifeDaycareOffsetReasons.slice(0, NUM_DAYS).map(v => String(v || '')) : new Array(NUM_DAYS).fill('');
                while (lifeDaycareOffsetReasons.length < NUM_DAYS) lifeDaycareOffsetReasons.push('');
            }

            // 4. 入力テーブル描画 & 補正設定テーブル描画
            renderInputTable();
            if (typeof renderOffsetTab === 'function') renderOffsetTab();

            // 5. 出力テーブル復元
            if (data.outputGrid && Array.isArray(data.outputGrid)) {
                const stdVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                const scheduler = new ShiftScheduler(staffList, {
                    standardHolidays: stdVal,
                    dates: term.dates,
                    dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                    isST: isST,
                    isSouth: isSouth,
                    isLife: isLife,
                    lifeDailyWork: getLinkedLifeDailyWork(),
                    stDailyWork: getLinkedSTDailyWork(),
                    stDailyHeadCount: getLinkedSTDailyHeadCount(),
                    stDailyFtWork: getLinkedSTDailyFtWork(),
                    stDailyEarly: getLinkedSTDailyEarly(),
                    stDailyLate: getLinkedSTDailyLate(),
                    stDailyEve: getLinkedSTDailyEve(),
                    stFloorFtCount: getLinkedSTFloorFtCount()
                });
                scheduler.grid = (Array.isArray(data.outputGrid) ? data.outputGrid : []).map(row => {
                    const rCopy = Array.isArray(row) ? row.map(c => ({ ...c })) : [];
                    while (rCopy.length < NUM_DAYS) rCopy.push({ symbol: '', isFixed: false });
                    return rCopy.slice(0, NUM_DAYS);
                });
                while (scheduler.grid.length < NUM_STAFF) {
                    scheduler.grid.push(new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false })));
                }

                // ★ 過去の旧エンジン（rev37以前）で生成された出力データがクラウドに残っており、
                // 26日目（日曜）に25.5名のような極端な落ち込み（実数負荷の最大-最小差 > 3.0）がある場合は、
                // 最新の平準化エンジンで自動再計算して異常値を即座に解消する
                let hasUnfixedSpecialInLoaded = false;
                for (let s = 0; s < NUM_STAFF; s++) {
                    if (!scheduler.grid[s]) continue;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const c = scheduler.grid[s][d];
                        if (c && !c.isFixed && (isRestrictedSpecial(c.symbol) || c.symbol === SYMBOLS.H8)) {
                            hasUnfixedSpecialInLoaded = true;
                            break;
                        }
                    }
                    if (hasUnfixedSpecialInLoaded) break;
                }
                const loadedLoads = [];
                const secArrays = { 'PT A': [], 'PT B': [], 'OT A': [], 'OT B': [], teamA: [], teamB: [] };
                for (let d = 0; d < NUM_DAYS; d++) {
                    loadedLoads.push(scheduler.getDailyEffectiveRealLoad(d));
                    if (typeof scheduler.getDailySectionWorkMap === 'function') {
                        const sm = scheduler.getDailySectionWorkMap(d);
                        secArrays['PT A'].push(sm['PT A']);
                        secArrays['PT B'].push(sm['PT B']);
                        secArrays['OT A'].push(sm['OT A']);
                        secArrays['OT B'].push(sm['OT B']);
                        secArrays.teamA.push(sm.teamA);
                        secArrays.teamB.push(sm.teamB);
                    }
                }
                const loadedLoadDiff = Math.max(...loadedLoads) - Math.min(...loadedLoads);
                const calcSpread = (arr) => arr.length > 0 ? (Math.max(...arr) - Math.min(...arr)) : 0;
                const maxSecSpread = Math.max(
                    calcSpread(secArrays['PT A']),
                    calcSpread(secArrays['PT B']),
                    calcSpread(secArrays['OT A']),
                    calcSpread(secArrays['OT B'])
                );
                const maxTeamSpread = Math.max(calcSpread(secArrays.teamA), calcSpread(secArrays.teamB));

                try {
                    if (loadedLoadDiff > 3.0 || (!data.sectionTeamLeveledRev45 && (maxSecSpread >= 5 || maxTeamSpread >= 6))) {
                        // まず既存のグリッドに対してクロススワップ平準化を適用
                        if (typeof scheduler.balanceDailyWorkforce === 'function') scheduler.balanceDailyWorkforce();
                        // もし初期配置から組み直した方がさらにセクション・チームのブレが小さく制約エラーも0件なら採用
                        const freshSched = new ShiftScheduler(staffList, {
                            standardHolidays: stdVal,
                            dates: term.dates,
                            dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                            isST: isST,
                            isSouth: isSouth,
                            isLife: isLife,
                            lifeDailyWork: getLinkedLifeDailyWork(),
                            stDailyWork: getLinkedSTDailyWork(),
                            stDailyHeadCount: getLinkedSTDailyHeadCount(),
                            stDailyFtWork: getLinkedSTDailyFtWork(),
                            stDailyEarly: getLinkedSTDailyEarly(),
                            stDailyLate: getLinkedSTDailyLate(),
                            stDailyEve: getLinkedSTDailyEve(),
                            stFloorFtCount: getLinkedSTFloorFtCount()
                        });
                        const reBase = freshSched.solveBaseSchedule({ force: true });
                        if (reBase && reBase.grid) {
                            if (hasUnfixedSpecialInLoaded) {
                                const reSpec = freshSched.assignSpecialDutiesToGrid({ force: true });
                                if (reSpec && reSpec.grid) {
                                    freshSched.grid = reSpec.grid;
                                }
                            }
                            const freshVal = validateScheduleGrid(freshSched.grid, staffList, {
                                dates: term.dates,
                                standardHolidays: stdVal,
                                isFinal: hasUnfixedSpecialInLoaded,
                                isST: isST,
                                isSouth: isSouth,
                                isLife: isLife,
                                stStaffData: linkedStStaffData,
                                linkedStStaffData: linkedStStaffData
                            });
                            const curVal = validateScheduleGrid(scheduler.grid, staffList, {
                                dates: term.dates,
                                standardHolidays: stdVal,
                                isFinal: hasUnfixedSpecialInLoaded,
                                isST: isST,
                                isSouth: isSouth,
                                isLife: isLife,
                                stStaffData: linkedStStaffData,
                                linkedStStaffData: linkedStStaffData
                            });
                            if (freshVal.errors.length <= curVal.errors.length) {
                                scheduler.grid = freshSched.grid;
                            }
                        }
                        data.outputGrid = scheduler.grid;
                        data.sectionTeamLeveledRev45 = true;
                        try {
                            localStorage.setItem(`${STORAGE_KEY_PREFIX}${targetStart}`, JSON.stringify(data));
                        } catch (e) {}
                    } else if (!data.sectionTeamLeveledRev45) {
                        if (typeof scheduler.balanceDailyWorkforce === 'function') scheduler.balanceDailyWorkforce();
                        data.outputGrid = scheduler.grid;
                        data.sectionTeamLeveledRev45 = true;
                        try {
                            localStorage.setItem(`${STORAGE_KEY_PREFIX}${targetStart}`, JSON.stringify(data));
                        } catch (e) {}
                    }

                    const newStats = scheduler.calculateStats();
                    lastScheduler = scheduler;
                    lastSolveResult = {
                        success: true,
                        grid: scheduler.grid,
                        stats: newStats
                    };
                    renderOutputTable(lastSolveResult.grid, newStats);
                    renderStatsDashboard(newStats);
                } catch (gridErr) {
                    console.warn('outputGrid復元フォールバック:', gridErr);
                    lastScheduler = scheduler;
                    lastSolveResult = {
                        success: true,
                        grid: scheduler.grid,
                        stats: calculateGridStats(scheduler.grid)
                    };
                    renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
                }
            } else {
                lastSolveResult = null;
                lastScheduler = null;
                clearOutputTables();
            }

            // 6. タブ復元
            if (data.activeTab && document.getElementById(data.activeTab)) {
                switchTab(data.activeTab);
            } else if (lastSolveResult && lastSolveResult.grid) {
                switchTab('outputTab');
            }

            undoStack.length = 0;
            redoStack.length = 0;
            updateUndoRedoUI();
            clearConflictHighlights();

            updateSaveStatusUI(new Date(data.updatedAt || Date.now()));
            renderSavedTermsSelect();
            return true;
        } catch (err) {
            console.error('復元に失敗しました:', err);
            return false;
        }
    }

    // 直前ターム（終了日が新ターム開始日の前日、または直近の過去ターム）を検索
    function findPreviousTerm(startDateStr) {
        try {
            if (!startDateStr) return null;

            // ★ ユーザー指示 (ver.36.9): 厳密に1つ前のタームのみを対象とし、未保存時は過去ターム（第1ターム等）へフォールバックせず空白（null）とする！
            let expectedPrevStart = null;
            if (Array.isArray(GLOBAL_TERMS)) {
                const curIdx = GLOBAL_TERMS.findIndex(t => t.startDate === startDateStr);
                if (curIdx > 0) {
                    expectedPrevStart = GLOBAL_TERMS[curIdx - 1].startDate;
                }
            }
            if (!expectedPrevStart) {
                const curD = new Date(startDateStr + 'T00:00:00');
                const prevStartD = new Date(curD);
                prevStartD.setDate(prevStartD.getDate() - 28);
                expectedPrevStart = `${prevStartD.getFullYear()}-${String(prevStartD.getMonth() + 1).padStart(2, '0')}-${String(prevStartD.getDate()).padStart(2, '0')}`;
            }

            // 1. マスター確定最終7日キャッシュに直前タームの有意データがあるか確認
            const rawMaster7 = localStorage.getItem(`shift_schedule_master_confirmed_last7_${expectedPrevStart}`);
            if (rawMaster7) {
                try {
                    const mObj = JSON.parse(rawMaster7);
                    if (mObj && typeof mObj === 'object' && Object.values(mObj).some(arr => Array.isArray(arr) && arr.some(v => v && String(v).trim() !== ''))) {
                        return expectedPrevStart;
                    }
                } catch (e) {}
            }

            // 2. 全病棟（1f, 2f, 3f, south, st, life, master）のいずれかに直前タームの有意な勤務データがあるか横断確認
            const allPrefixes = [
                'shift_schedule_1f_term_',
                'shift_schedule_2f_term_',
                'shift_schedule_3f_term_',
                'shift_schedule_south_term_',
                'shift_schedule_st_term_',
                'shift_schedule_life_term_',
                'shift_schedule_master_term_'
            ];
            for (const pfx of allPrefixes) {
                const raw = localStorage.getItem(`${pfx}${expectedPrevStart}`);
                if (!raw) continue;
                try {
                    const d = JSON.parse(raw);
                    const hasGridData = Array.isArray(d.outputGrid) && d.outputGrid.some(row => Array.isArray(row) && row.some(c => {
                        const sym = (c && typeof c === 'object') ? c.symbol : c;
                        return sym && String(sym).trim() !== '';
                    }));
                    const hasDaysData = Array.isArray(d.staffList) && d.staffList.some(st => Array.isArray(st.days) && st.days.some(v => v && String(v).trim() !== ''));
                    if (hasGridData || hasDaysData) {
                        return expectedPrevStart;
                    }
                } catch (e) {}
            }

            // 直前タームに有意データがなければ null（空白のまま）を返す！
            return null;
        } catch (e) {
            console.error('直前タームの検索エラー:', e);
            return null;
        }
    }

    // セルまたはオブジェクトから安全に文字列シンボルを抽出するヘルパー（[object Object] の混入を100%防止）
    function extractCellSymbol(cell) {
        if (cell === null || cell === undefined) return '';
        if (typeof cell === 'object') {
            return (cell.symbol !== undefined && cell.symbol !== null) ? String(cell.symbol).trim() : '';
        }
        const str = String(cell).trim();
        return (str === '[object Object]') ? '' : str;
    }

    // ==========================================
    // ★ ユーザー指示: 統括マスターテーブルから全スタッフの最新確定最終7日データを自動集約・保存
    // マスターテーブルで施された微調整（早・遅の変更、公休移動等）を確実に保持
    // ==========================================
    function saveMasterConfirmedLast7Days(termStartDate) {
        if (!termStartDate) return;
        try {
            const term = getTermInfo(termStartDate);
            const numDays = term.dates.length;
            const confirmedMap = {};

            // 各フロア（1f, 2f, 3f, south）の最終確定グリッドから最終7日を抽出
            ['1f', '2f', '3f', 'south'].forEach(flId => {
                const raw = localStorage.getItem(`shift_schedule_${flId}_term_${termStartDate}`);
                if (raw) {
                    try {
                        const data = JSON.parse(raw);
                        if (Array.isArray(data.staffList) && Array.isArray(data.outputGrid)) {
                            data.staffList.forEach((st, sIdx) => {
                                const name = (st.name || '').trim();
                                const row = data.outputGrid[sIdx];
                                if (name && Array.isArray(row) && row.length >= 7) {
                                    const rLen = row.length;
                                    confirmedMap[name] = [
                                        extractCellSymbol(row[rLen - 7]),
                                        extractCellSymbol(row[rLen - 6]),
                                        extractCellSymbol(row[rLen - 5]),
                                        extractCellSymbol(row[rLen - 4]),
                                        extractCellSymbol(row[rLen - 3]),
                                        extractCellSymbol(row[rLen - 2]),
                                        extractCellSymbol(row[rLen - 1])
                                    ];
                                }
                            });
                        }
                    } catch (e) {}
                }
            });

            // STスタッフの最終7日
            const rawSt = localStorage.getItem(`shift_schedule_st_term_${termStartDate}`);
            if (rawSt) {
                try {
                    const stData = JSON.parse(rawSt);
                    if (Array.isArray(stData.staffList) && Array.isArray(stData.outputGrid)) {
                        stData.staffList.forEach((st, sIdx) => {
                            const name = (st.name || '').trim();
                            const row = stData.outputGrid[sIdx];
                            if (name && Array.isArray(row) && row.length >= 7) {
                                const rLen = row.length;
                                confirmedMap[name] = [
                                    extractCellSymbol(row[rLen - 7]),
                                    extractCellSymbol(row[rLen - 6]),
                                    extractCellSymbol(row[rLen - 5]),
                                    extractCellSymbol(row[rLen - 4]),
                                    extractCellSymbol(row[rLen - 3]),
                                    extractCellSymbol(row[rLen - 2]),
                                    extractCellSymbol(row[rLen - 1])
                                ];
                            }
                        });
                    }
                } catch (e) {}
            }

            // 生活期スタッフの最終7日
            const rawLife = localStorage.getItem(`shift_schedule_life_term_${termStartDate}`);
            if (rawLife) {
                try {
                    const lifeData = JSON.parse(rawLife);
                    if (Array.isArray(lifeData.staffList) && Array.isArray(lifeData.outputGrid)) {
                        lifeData.staffList.forEach((st, sIdx) => {
                            const name = (st.name || '').trim();
                            const row = lifeData.outputGrid[sIdx];
                            if (name && Array.isArray(row) && row.length >= 7) {
                                const rLen = row.length;
                                confirmedMap[name] = [
                                    extractCellSymbol(row[rLen - 7]),
                                    extractCellSymbol(row[rLen - 6]),
                                    extractCellSymbol(row[rLen - 5]),
                                    extractCellSymbol(row[rLen - 4]),
                                    extractCellSymbol(row[rLen - 3]),
                                    extractCellSymbol(row[rLen - 2]),
                                    extractCellSymbol(row[rLen - 1])
                                ];
                            }
                        });
                    }
                } catch (e) {}
            }

            localStorage.setItem(`shift_schedule_master_confirmed_last7_${termStartDate}`, JSON.stringify(confirmedMap));
            // 過去コードとの互換性用
            localStorage.setItem(`shift_schedule_master_confirmed_last5_${termStartDate}`, JSON.stringify(confirmedMap));
        } catch (e) {
            console.warn('saveMasterConfirmedLast7Days error:', e);
        }
    }
    const saveMasterConfirmedLast5Days = saveMasterConfirmedLast7Days;

    // ★ ユーザー指示: 直前タームの最終7日間実績を反映する（マスターテーブルで微調整されたデータを最優先で引っ張る！）
    function applyPreviousTermHistory(prevStartDateStr, showToastMsg = true) {
        try {
            let appliedCount = 0;
            const prevStaffByName = new Map();
            let usedSource = 'フロア保存データ';

            // 1. 【最優先】マスターテーブル統括ファイルで確定・微調整された最終7日間実績をチェック
            let rawMasterConfirmed = localStorage.getItem(`shift_schedule_master_confirmed_last7_${prevStartDateStr}`);
            if (!rawMasterConfirmed) {
                rawMasterConfirmed = localStorage.getItem(`shift_schedule_master_confirmed_last5_${prevStartDateStr}`);
            }
            if (rawMasterConfirmed) {
                try {
                    const masterMap = JSON.parse(rawMasterConfirmed);
                    if (masterMap && typeof masterMap === 'object') {
                        Object.keys(masterMap).forEach(name => {
                            let arr = masterMap[name];
                            if (Array.isArray(arr)) {
                                let last7 = arr.map(v => extractCellSymbol(v));
                                while (last7.length < 7) last7.unshift('');
                                if (last7.length > 7) last7 = last7.slice(-7);
                                prevStaffByName.set(name.trim(), last7);
                            }
                        });
                        if (prevStaffByName.size > 0) {
                            usedSource = '👑 マスターテーブル統括データ（微調整反映済）';
                        }
                    }
                } catch (e) {}
            }

            // 1-2. マスターテーブル保存データ（shift_schedule_master_term_*）から最新微調整済みグリッドを抽出
            if (prevStaffByName.size === 0) {
                const rawMasterTerm = localStorage.getItem(`shift_schedule_master_term_${prevStartDateStr}`);
                if (rawMasterTerm) {
                    try {
                        const mData = JSON.parse(rawMasterTerm);
                        if (mData && Array.isArray(mData.staffList) && Array.isArray(mData.outputGrid)) {
                            mData.staffList.forEach((mst, mIdx) => {
                                const normName = (mst.name || '').trim();
                                if (!normName) return;
                                const row = mData.outputGrid[mIdx];
                                if (Array.isArray(row) && row.length >= 7) {
                                    const rLen = row.length;
                                    const last7 = [
                                        extractCellSymbol(row[rLen - 7]),
                                        extractCellSymbol(row[rLen - 6]),
                                        extractCellSymbol(row[rLen - 5]),
                                        extractCellSymbol(row[rLen - 4]),
                                        extractCellSymbol(row[rLen - 3]),
                                        extractCellSymbol(row[rLen - 2]),
                                        extractCellSymbol(row[rLen - 1])
                                    ];
                                    prevStaffByName.set(normName, last7);
                                }
                            });
                            if (prevStaffByName.size > 0) {
                                usedSource = '👑 マスターテーブル保存データ（微調整反映済）';
                            }
                        }
                    } catch (e) {}
                }
            }

            // 2. 全病棟（1f, 2f, 3f, south, st, life）の最新確定データ（マスター修正が即時書き戻される実体）を全館横断で氏名照合！
            //    ※ 病棟異動者（前ターム1階 → 今ターム2階）および別PC環境でも100%マスター最新確定実績を引き継ぐ
            const allDeptIdsForPrev = ['1f', '2f', '3f', 'south', 'st', 'life'];
            allDeptIdsForPrev.forEach(dId => {
                const raw = localStorage.getItem(`shift_schedule_${dId}_term_${prevStartDateStr}`);
                if (!raw) return;
                try {
                    const prevData = JSON.parse(raw);
                    if (prevData && Array.isArray(prevData.staffList)) {
                        prevData.staffList.forEach((pst, pIdx) => {
                            const normName = (pst.name || '').trim();
                            if (!normName || prevStaffByName.has(normName)) return;
                            let last7 = new Array(7).fill('');
                            if (prevData.outputGrid && prevData.outputGrid[pIdx] && prevData.outputGrid[pIdx].length >= 7) {
                                const row = prevData.outputGrid[pIdx];
                                const rLen = row.length;
                                last7 = [
                                    extractCellSymbol(row[rLen - 7]),
                                    extractCellSymbol(row[rLen - 6]),
                                    extractCellSymbol(row[rLen - 5]),
                                    extractCellSymbol(row[rLen - 4]),
                                    extractCellSymbol(row[rLen - 3]),
                                    extractCellSymbol(row[rLen - 2]),
                                    extractCellSymbol(row[rLen - 1])
                                ];
                            } else if (Array.isArray(pst.days) && pst.days.length >= 7) {
                                const dLen = pst.days.length;
                                last7 = [
                                    extractCellSymbol(pst.days[dLen - 7]),
                                    extractCellSymbol(pst.days[dLen - 6]),
                                    extractCellSymbol(pst.days[dLen - 5]),
                                    extractCellSymbol(pst.days[dLen - 4]),
                                    extractCellSymbol(pst.days[dLen - 3]),
                                    extractCellSymbol(pst.days[dLen - 2]),
                                    extractCellSymbol(pst.days[dLen - 1])
                                ];
                            }
                            if (last7.some(v => v !== '')) {
                                prevStaffByName.set(normName, last7);
                                if (usedSource === 'フロア保存データ') {
                                    usedSource = '👑 マスター統合・全館確定データ';
                                }
                            }
                        });
                    }
                } catch (e) {}
            });

            for (let s = 0; s < NUM_STAFF; s++) {
                if (!staffList[s]) continue;
                const curName = (staffList[s].name || '').trim();
                const prevName = (staffList[s].prevName || '').trim();

                // 照合優先: 1. 現在の氏名、2. 改姓・旧姓（prevName）
                let last7 = prevStaffByName.get(curName) || (prevName ? prevStaffByName.get(prevName) : null);
                if (last7) {
                    staffList[s].prevDays = last7.map(v => extractCellSymbol(v));
                    if (staffList[s].prevDays.some(v => v !== '')) appliedCount++;
                } else {
                    // 過去に該当名がない新規中途採用等のスタッフ
                    staffList[s].prevDays = new Array(7).fill('');
                }
            }

            renderInputTable();
            saveCurrentTermToStorage();

            if (showToastMsg) {
                const prevD = new Date(prevStartDateStr + 'T00:00:00');
                const prevEndD = new Date(prevD);
                prevEndD.setDate(prevEndD.getDate() + 27);
                const titleStr = `${prevD.getMonth() + 1}/${prevD.getDate()}～${prevEndD.getMonth() + 1}/${prevEndD.getDate()}`;
                showToast(`🔗 直前ターム（${titleStr}）の最終7日実績を【${usedSource}】から取り込みました（${appliedCount}名分反映）`);
            }
            return true;
        } catch (e) {
            console.error('前ターム実績の反映に失敗しました:', e);
            return false;
        }
    }

    function initNewTerm(newStartDate) {
        const dateInput = document.getElementById('termStartDate');
        if (dateInput) dateInput.value = newStartDate;
        currentWorkingStartDate = newStartDate;

        // 先に getTermInfo() を呼んで NUM_DAYS (28 or 29) を確定させる
        const term = getTermInfo();


        // ★ ST所属スタッフ連携データの読み込み（病棟テーブル時）
        loadLinkedSTData(newStartDate);
        loadLinkedLifeData(newStartDate);

        // スタッフ基本設定マスターを引き継ぎ復元！（※備考 remarks はターム固有のため白紙リセット）
        loadStaffMaster();
        staffList.forEach(s => {
            enforceRoleExclusivity(s);
            s.remarks = '';
            s.prevDays = new Array(7).fill('');
            s.days = new Array(NUM_DAYS).fill('');
        });
        autoAssignedRefKeys.clear();
        autoAssignedStaffIds.clear();
        lastSolveResult = null;
        lastScheduler = null;

        // ★ 公休枠制限: 第13ターム（29日間）なら 8.5日、通常ターム（28日間）なら 8.0日
        const stdHolidaySelect = document.getElementById('standardHolidaySelect');
        if (stdHolidaySelect) {
            stdHolidaySelect.value = term.isTerm13 ? '8.5' : '8.0';
        }

        dayOffsets = createDefaultDayOffsets(term.dates);
        dayOffsetReasons = new Array(NUM_DAYS).fill('');
        lifeVisitOffsets = new Array(NUM_DAYS).fill(0);
        lifeVisitOffsetReasons = new Array(NUM_DAYS).fill('');
        lifeDaycareOffsets = new Array(NUM_DAYS).fill(0);
        lifeDaycareOffsetReasons = new Array(NUM_DAYS).fill('');

        // ★ 直前タームが存在すれば、その最終7日間の勤務実績を自動連携！
        const prevTerm = findPreviousTerm(newStartDate);
        if (prevTerm) {
            applyPreviousTermHistory(prevTerm, false);
        }

        renderInputTable();
        if (typeof renderOffsetTab === 'function') renderOffsetTab();
        clearOutputTables();
        switchTab('inputTab');

        undoStack.length = 0;
        redoStack.length = 0;
        updateUndoRedoUI();
        clearConflictHighlights();

        saveStaffMaster();
        saveCurrentTermToStorage();

        if (prevTerm) {
            const pD = new Date(prevTerm + 'T00:00:00');
            const pTermDef = findTermByStartDate(prevTerm);
            const pDays = pTermDef ? pTermDef.numDays : 28;
            const pEndD = new Date(pD);
            pEndD.setDate(pEndD.getDate() + (pDays - 1));
            const pTitle = `${pD.getMonth() + 1}/${pD.getDate()}～${pEndD.getMonth() + 1}/${pEndD.getDate()}`;
            showToast(`🆕 新規期間（${term.title}）を開始しました（直前 ${pTitle} の最終5日実績を自動入力済）`);
        }
        renderSavedTermsSelect();
    }

    // ==========================================
    // ★ 戻る（Undo） / やり直す（Redo） 履歴管理
    // ==========================================
    const MAX_HISTORY = 50;
    const undoStack = [];
    const redoStack = [];

    // ★ マスターテーブル専用 Undo/Redo 履歴スタック
    const masterUndoStack = [];
    const masterRedoStack = [];

    function pushMasterHistory(action) {
        masterUndoStack.push(action);
        if (masterUndoStack.length > MAX_HISTORY) {
            masterUndoStack.shift();
        }
        masterRedoStack.length = 0;
        updateUndoRedoUI();
    }

    function getHistorySnapshot() {
        return {
            staffList: staffList.map(s => ({
                id: s.id,
                name: s.name,
                isUnused: !!s.isUnused,
                floor: s.floor || '',
                section: s.section || '',
                can8: !!s.can8,
                noEarly: !!s.noEarly,
                noLate: !!s.noLate,
                noEve: !!s.noEve,
                canSched: !!s.canSched,
                isSectionChief: !!s.isSectionChief,
                isChief: !!s.isChief,
                isSubChief: !!s.isSubChief,
                isHalf: !!s.isHalf,
                isZeroCount: !!s.isZeroCount,
                isFirstYear: !!s.isFirstYear,
                lifeSection: s.lifeSection || '',
                haSection: s.haSection || '',
                jobTitle: s.jobTitle || '',
                isFullTime: !!s.isFullTime,
                allow6Consec: !!s.allow6Consec,
                isLongLeave: !!s.isLongLeave,
                isSatSunOff: !!s.isSatSunOff,
                isSunOff: !!s.isSunOff,
                prevName: s.prevName || '',
                remarks: s.remarks || '',
                prevDays: [...s.prevDays],
                days: [...s.days]
            })),
            startDate: document.getElementById('termStartDate')?.value || currentWorkingStartDate,
            dayOffsets: [...dayOffsets],
            outputGrid: (lastSolveResult && lastSolveResult.grid) ? lastSolveResult.grid.map(row => row.map(c => ({ ...c }))) : null,
            outputStats: (lastSolveResult && lastSolveResult.stats) ? JSON.parse(JSON.stringify(lastSolveResult.stats)) : null,
            stTermJson: localStorage.getItem(`shift_schedule_st_term_${document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01'}`),
            lifeTermJson: localStorage.getItem(`shift_schedule_life_term_${document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01'}`)
        };
    }

    function pushHistory() {
        undoStack.push(getHistorySnapshot());
        if (undoStack.length > MAX_HISTORY) {
            undoStack.shift();
        }
        redoStack.length = 0; // 新規操作時はredoをクリア
        updateUndoRedoUI();
        saveCurrentTermToStorage();
    }

    function syncMasterUndoRedoToServer(action, targetJson) {
        try {
            if (!action || !action.saveDeptId || !action.curStartDate || !targetJson) return;
            const parsed = JSON.parse(targetJson);
            fetch('/api/cloud_sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    deptId: action.saveDeptId,
                    lastActiveDate: action.curStartDate,
                    termDate: action.curStartDate,
                    termData: parsed,
                    savedTerms: [action.curStartDate]
                })
            }).catch(e => console.warn('マスターUndo/Redoのサーバー保存失敗:', e));
            if (typeof saveMasterConfirmedLast7Days === 'function') {
                saveMasterConfirmedLast7Days(action.curStartDate);
            }
        } catch (err) {
            console.warn('マスターUndo/Redoサーバー同期スキップ:', err);
        }
    }

    function undo() {
        if (isMaster) {
            if (masterUndoStack.length === 0) return;
            const action = masterUndoStack.pop();
            masterRedoStack.push(action);
            try {
                if (action.prevJson !== null && action.prevJson !== undefined) {
                    localStorage.setItem(action.targetKey, action.prevJson);
                }
                if (action.openFloors && Array.isArray(action.openFloors)) {
                    masterExpandedFloors.clear();
                    action.openFloors.forEach(flId => masterExpandedFloors.add(flId));
                }
                syncMasterUndoRedoToServer(action, action.prevJson);
                renderMasterIntegrationView();
                updateUndoRedoUI();
                showToast('↩ 直前の状態に戻しました');
            } catch (err) {
                console.error('マスターUndoエラー:', err);
            }
            return;
        }

        if (undoStack.length === 0) return;
        redoStack.push(getHistorySnapshot());
        const prevState = undoStack.pop();
        restoreHistoryState(prevState);
        updateUndoRedoUI();
        saveStaffMaster();
        saveCurrentTermToStorage();
        showToast('↩ 直前の状態に戻しました');
    }

    function redo() {
        if (isMaster) {
            if (masterRedoStack.length === 0) return;
            const action = masterRedoStack.pop();
            masterUndoStack.push(action);
            try {
                if (action.nextJson !== null && action.nextJson !== undefined) {
                    localStorage.setItem(action.targetKey, action.nextJson);
                }
                if (action.openFloors && Array.isArray(action.openFloors)) {
                    masterExpandedFloors.clear();
                    action.openFloors.forEach(flId => masterExpandedFloors.add(flId));
                }
                syncMasterUndoRedoToServer(action, action.nextJson);
                renderMasterIntegrationView();
                updateUndoRedoUI();
                showToast('↪ やり直しました');
            } catch (err) {
                console.error('マスターRedoエラー:', err);
            }
            return;
        }

        if (redoStack.length === 0) return;
        undoStack.push(getHistorySnapshot());
        const nextState = redoStack.pop();
        restoreHistoryState(nextState);
        updateUndoRedoUI();
        saveStaffMaster();
        saveCurrentTermToStorage();
        showToast('↪ やり直しました');
    }

    function restoreHistoryState(state) {
        if (!state) return;
        if (state.startDate) {
            const startDateInput = document.getElementById('termStartDate');
            if (startDateInput && startDateInput.value !== state.startDate) {
                startDateInput.value = state.startDate;
                currentWorkingStartDate = state.startDate;
                getTermInfo();
            }
        }
        if (Array.isArray(state.dayOffsets)) {
            dayOffsets = [...state.dayOffsets];
            if (typeof updateDayOffsetDisplay === 'function') updateDayOffsetDisplay();
        }
        if (state.staffList) {
            state.staffList.forEach((s, idx) => {
                if (staffList[idx]) {
                    staffList[idx].name = cleanTextValue(s.name) || staffList[idx].name;
                    staffList[idx].isUnused = s.isUnused !== undefined ? !!s.isUnused : (idx >= 48);
                    staffList[idx].floor = s.floor || staffList[idx].floor || '';
                    staffList[idx].section = s.section || '';
                    staffList[idx].can8 = !!s.can8;
                    staffList[idx].noEarly = !!s.noEarly;
                    staffList[idx].noLate = !!s.noLate;
                    staffList[idx].noEve = !!s.noEve;
                    staffList[idx].canSched = !!s.canSched;
                    staffList[idx].isSectionChief = !!s.isSectionChief;
                    staffList[idx].isChief = !!s.isChief;
                    staffList[idx].isSubChief = !!s.isSubChief;
                    staffList[idx].isHalf = !!s.isHalf;
                    staffList[idx].isZeroCount = !!s.isZeroCount;
                    staffList[idx].isFirstYear = !!s.isFirstYear;
                    staffList[idx].lifeSection = s.lifeSection || '';
                    staffList[idx].haSection = s.haSection || '';
                    staffList[idx].jobTitle = s.jobTitle || '';
                    staffList[idx].isFullTime = !!s.isFullTime;
                    staffList[idx].allow6Consec = !!s.allow6Consec;
                    staffList[idx].isLongLeave = !!s.isLongLeave;
                    staffList[idx].isSatSunOff = !!s.isSatSunOff;
                    staffList[idx].isSunOff = !!s.isSunOff;
                    staffList[idx].prevName = cleanTextValue(s.prevName || '');
                    staffList[idx].remarks = cleanTextValue(s.remarks || '');
                    enforceRoleExclusivity(staffList[idx]);
                    staffList[idx].prevDays = [...s.prevDays];
                    staffList[idx].days = [...s.days];
                }
            });
        }
        // STおよび生活期ハ連携データの復元
        const curTermDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        if (state.stTermJson !== undefined) {
            if (state.stTermJson) {
                localStorage.setItem(`shift_schedule_st_term_${curTermDate}`, state.stTermJson);
            } else {
                localStorage.removeItem(`shift_schedule_st_term_${curTermDate}`);
            }
            if (typeof loadLinkedSTData === 'function') loadLinkedSTData();
        }
        if (state.lifeTermJson !== undefined) {
            if (state.lifeTermJson) {
                localStorage.setItem(`shift_schedule_life_term_${curTermDate}`, state.lifeTermJson);
            } else {
                localStorage.removeItem(`shift_schedule_life_term_${curTermDate}`);
            }
            if (typeof loadLinkedLifeData === 'function') loadLinkedLifeData();
        }

        // 出力シートの復元
        if (state.outputGrid) {
            const restoredGrid = state.outputGrid.map(row => row.map(c => ({ ...c })));
            if (!lastSolveResult) {
                lastSolveResult = { grid: restoredGrid, stats: state.outputStats || null };
            } else {
                lastSolveResult.grid = restoredGrid;
                if (state.outputStats) lastSolveResult.stats = state.outputStats;
            }
            if (lastScheduler) {
                lastScheduler.grid = lastSolveResult.grid;
                lastScheduler.dayOffsets = [...dayOffsets];
                if (typeof getLinkedSTDailyWork === 'function') lastScheduler.stDailyWork = getLinkedSTDailyWork();
                if (typeof getLinkedSTDailyEarly === 'function') lastScheduler.stDailyEarly = getLinkedSTDailyEarly();
                if (typeof getLinkedSTDailyLate === 'function') lastScheduler.stDailyLate = getLinkedSTDailyLate();
                if (typeof getLinkedSTDailyEve === 'function') lastScheduler.stDailyEve = getLinkedSTDailyEve();
                if (typeof getLinkedLifeDailyWork === 'function') lastScheduler.lifeDailyWork = getLinkedLifeDailyWork();
                const newStats = lastScheduler.calculateStats();
                lastSolveResult.stats = newStats;
                renderOutputTable(lastSolveResult.grid, newStats);
                renderStatsDashboard(newStats);
            } else {
                renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
            }
        } else {
            // 自動生成前の状態へ復元（ver.37.6: 未定義 resetOutputTable() を正規 clearOutputTables() へ修正）
            lastSolveResult = null;
            clearOutputTables();
        }
        renderInputTable();

        const activeTab = document.querySelector('.tab-panel.active')?.id;
        if (activeTab === 'outputTab') {
            checkWorkAreaConstraints(false);
        } else if (activeTab === 'checkTab') {
            checkFinalConstraints(false);
        } else if (activeTab === 'inputTab') {
            checkInputConstraints(false);
        }
    }

    function updateUndoRedoUI() {
        const undoDisabled = isMaster ? (masterUndoStack.length === 0) : (undoStack.length === 0);
        const redoDisabled = isMaster ? (masterRedoStack.length === 0) : (redoStack.length === 0);
        const undoBtns = [
            document.getElementById('undoBtn'),
            document.getElementById('headerUndoBtn'),
            document.getElementById('outputUndoBtn'),
            document.getElementById('checkUndoBtn')
        ];
        const redoBtns = [
            document.getElementById('redoBtn'),
            document.getElementById('outputRedoBtn'),
            document.getElementById('checkRedoBtn')
        ];

        undoBtns.forEach(btn => {
            if (btn) {
                btn.disabled = undoDisabled;
                btn.style.opacity = undoDisabled ? '0.5' : '1';
                btn.style.cursor = undoDisabled ? 'not-allowed' : 'pointer';
            }
        });
        redoBtns.forEach(btn => {
            if (btn) {
                btn.disabled = redoDisabled;
                btn.style.opacity = redoDisabled ? '0.5' : '1';
                btn.style.cursor = redoDisabled ? 'not-allowed' : 'pointer';
            }
        });
    }

    // サンプルデータの生成（現場の運用に合わせて各属性を設定）
    function loadSampleData() {
        initTermSelector();
    // ★ 生活期テーブルでは「✨ 特殊勤務を入れる」ボタンは不要のため完全非表示化
    if (isLife) {
        const specBtn = document.getElementById('assignSpecialDutiesBtn');
        if (specBtn) specBtn.style.display = 'none';
        const fSpecBtn = document.getElementById('forceAssignSpecialBtn');
        if (fSpecBtn) fSpecBtn.style.display = 'none';
    }

    initStaffData();

        const names = [
            "佐藤 健一", "鈴木 美咲", "高橋 浩", "田中 優子", "伊藤 直樹",
            "渡辺 恵子", "山本 大介", "中村 陽子", "小林 誠", "加藤 真理",
            "吉田 拓也", "山田 綾子", "佐々木 亮", "山口 香織", "松本 健",
            "井上 裕子", "木村 剛", "林 由美", "斎藤 翔太", "清水 さやか",
            "山崎 達也", "森 千春", "池田 健二", "橋本 麻美", "阿部 孝",
            "石川 智子", "山下 勇気", "中島 瞳", "石井 秀樹", "小川 美緒",
            "前田 慎太郎", "岡田 菜々", "長谷川 徹", "藤田 美紀", "後藤 雅人",
            "近藤 智子", "村上 康平", "遠藤 涼子", "青木 悠", "坂本 由加",
            "斉藤 貴之", "福田 裕美", "三浦 健司", "藤井 留美", "岡本 俊樹",
            "松田 裕子", "中川 雄太", "中野 亜紀", "原田 隆", "小野 奈央"
        ];

        names.forEach((name, idx) => {
            if (staffList[idx]) staffList[idx].name = name;
        });

        // 属性フラグ設定
        staffList.forEach((s, idx) => {
            s.can8 = (idx < 9);       // 8時可: 1〜9番目
            s.canSched = (idx < 8);   // スケ可: 8名
            s.isRole = (idx < 6);     // 役職: 6名
            s.isFullTime = (idx < 10); // 専従: 10名
            s.allow6Consec = (idx === 19 || idx === 20); // 20番・21番は6連勤可
            // セクション初期割り当て（PT A, PT B, OT A, OT B 各12名）
            if (idx < 12) s.section = 'PT A';
            else if (idx < 24) s.section = 'PT B';
            else if (idx < 36) s.section = 'OT A';
            else if (idx < 48) s.section = 'OT B';
            else s.section = '';
        });

        // 個別不可フラグ（現場の実態画像に合わせて設定）
        staffList[12].noEarly = true; // 13番 佐々木さん（早・遅・E不可）
        staffList[12].noLate = true;
        staffList[12].noEve = true;
        staffList[14].noEve = true;   // 15番 松本さん（E不可）
        staffList[15].noEve = true;   // 16番 井上さん（E不可）

        // 前ターム実績（画像の通り設定）
        staffList[0].prevDays = ['○', '○', '休', '○', '○'];
        staffList[1].prevDays = ['休', '休', '○', '○', '○'];
        staffList[2].prevDays = ['○', '休', '○', '○', '休'];
        staffList[3].prevDays = ['○', '○', '○', '○', '休'];
        staffList[4].prevDays = ['休', '○', '○', '○', '○'];
        staffList[5].prevDays = ['○', '○', '休', '○', '○'];
        staffList[6].prevDays = ['休', '休', '○', '○', '○'];
        staffList[7].prevDays = ['○', '休', '○', '○', '休'];
        staffList[8].prevDays = ['○', '○', '○', '○', '休'];

        for (let i = 9; i < NUM_STAFF; i++) {
            const patterns = [
                ['休', '○', '○', '○', '○'],
                ['○', '○', '休', '○', '○'],
                ['休', '休', '○', '○', '○'],
                ['○', '休', '○', '○', '休'],
                ['○', '○', '○', '○', '休']
            ];
            staffList[i].prevDays = [...patterns[i % patterns.length]];
        }

        // 当タームの事前固定枠（画像の通り反映）
        staffList[0].days[3] = '休'; // 佐藤さん 4日目休
        staffList[1].days[4] = '有'; staffList[1].days[8] = '休'; // 鈴木さん
        staffList[2].days[13] = '休'; // 高橋さん 14日目休
        staffList[3].days[19] = '休'; // 田中さん 20日目休
        staffList[5].days[0] = '休'; // 渡辺さん 1日目休、10〜14日目夏リフ
        staffList[5].days[9] = '上1'; staffList[5].days[10] = '上2'; staffList[5].days[11] = '上3'; staffList[5].days[12] = '上4'; staffList[5].days[13] = '上5';
        staffList[6].days[6] = '休'; // 山本さん 7日目休
        staffList[7].days[12] = '休'; // 中村さん 13日目休
        staffList[8].days[17] = '休'; // 小林さん 18日目休
        staffList[9].days[15] = '有'; // 加藤さん 16日目有
        staffList[10].days[13] = '出'; staffList[10].days[14] = '出'; // 吉田さん 14,15日目出張
        staffList[11].days[4] = '休'; // 山田さん 5日目休
        staffList[12].days[9] = '休'; // 佐々木さん 10日目休
        staffList[13].days[14] = '休'; // 山口さん 15日目休
        staffList[14].days[20] = '休'; // 松本さん 21日目休

        // その他のスタッフの希望休（28日間に均等分散）
        for (let i = 15; i < NUM_STAFF; i++) {
            const d1 = (i * 3 + 2) % 27;
            staffList[i].days[d1] = (i % 6 === 0) ? '有' : '休';
        }

        clearConflictHighlights();
        renderInputTable();
    }

    // 矛盾（解なし）検証用データ
    function loadConflictSampleData() {
        initStaffData();
        loadSampleData();

        // 10日目に希望休・有休を集中させ、出勤可能人数を不足させる
        for (let s = 0; s < 45; s++) {
            staffList[s].days[9] = (s % 4 === 0) ? '有' : '休';
        }

        renderInputTable();
        alert('【エラーハンドリング検証用データ】を投入しました。\n「10日目」に希望休が集中しています。\n「⚡ 勤務表を自動生成する」を押すと、障壁となっている10日目の休みセルが【薄いブルーで網掛け】されます。');
    }

    // ★ 日別出勤増減枠（プラス要因・マイナス要因）の操作
    function renderDayOffsetCtrl(d) {
        const rawVal = dayOffsets[d] || 0;
        const val = Math.round(rawVal * 10) / 10;
        const valText = val > 0 ? `+${val}` : (val < 0 ? `${val}` : '±0');
        const cls = val > 0 ? 'offset-pos' : (val < 0 ? 'offset-neg' : '');
        return `
            <div class="day-offset-ctrl" data-d="${d}" title="この日の出勤加減枠（0.5刻み、例: 行事で+0.5、減員で-0.5）" style="display:inline-flex; align-items:center; justify-content:center; gap:1px; width:100%;">
                <button type="button" class="day-offset-btn offset-minus" data-d="${d}" title="出勤人数を-0.5" style="width:13px; height:16px; font-size:10px; line-height:1; padding:0;">-</button>
                <span class="day-offset-val ${cls}" data-d="${d}" style="min-width:20px; font-size:0.72rem; font-weight:700; text-align:center;">${valText}</span>
                <button type="button" class="day-offset-btn offset-plus" data-d="${d}" title="出勤人数を+0.5" style="width:13px; height:16px; font-size:10px; line-height:1; padding:0;">+</button>
            </div>
        `;
    }

    function setDayOffset(d, delta) {
        if (d < 0 || d >= NUM_DAYS) return;
        pushHistory();
        const cur = dayOffsets[d] || 0;
        // 0.5刻みで加減算
        const nextVal = Math.round((cur + delta) * 10) / 10;
        dayOffsets[d] = Math.max(-10, Math.min(10, nextVal));

        updateDayOffsetDisplay();

        // 出力テーブル・ダッシュボードが表示されていればリアルタイム再計算
        if (lastSolveResult && lastScheduler) {
            lastScheduler.dayOffsets = [...dayOffsets];
            const newStats = lastScheduler.calculateStats();
            lastSolveResult.stats = newStats;
            renderOutputTable(lastSolveResult.grid, newStats);
            renderStatsDashboard(newStats);
        }

        const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
        saveCurrentTermToStorage(curDate);
    }

    function updateDayOffsetDisplay() {
        document.querySelectorAll('.day-offset-ctrl').forEach(ctrl => {
            const d = parseInt(ctrl.dataset.d, 10);
            if (isNaN(d) || d < 0 || d >= NUM_DAYS) return;
            const val = dayOffsets[d] || 0;
            const valSpan = ctrl.querySelector('.day-offset-val');
            if (valSpan) {
                valSpan.textContent = val > 0 ? `+${val}` : (val < 0 ? `${val}` : '±0');
                valSpan.className = `day-offset-val ${val > 0 ? 'offset-pos' : (val < 0 ? 'offset-neg' : '')}`;
            }
        });
    }

    // ★ ユーザー指示 (ver.37.7): 備考文字数に合わせて備考列幅を右側へ自動拡張する共通計算ヘルパー
    function calcRemarksColWidth(list) {
        let maxPx = 220;
        if (Array.isArray(list)) {
            list.forEach(st => {
                const txt = (st && st.remarks) ? String(st.remarks) : '';
                if (!txt) return;
                let px = 0;
                for (let i = 0; i < txt.length; i++) {
                    const code = txt.charCodeAt(i);
                    px += (code <= 0x7f) ? 8 : 14;
                }
                const needed = px + 40;
                if (needed > maxPx) maxPx = needed;
            });
        }
        return Math.ceil(maxPx);
    }

    function syncInputRemarksColumnWidth() {
        const w = calcRemarksColWidth(staffList);
        document.querySelectorAll('#inputTableHead th.remarks-col, #inputTableBody td.remarks-col').forEach(el => {
            el.style.minWidth = `${w}px`;
            el.style.width = `${w}px`;
            el.style.maxWidth = 'none';
        });
        document.querySelectorAll('#inputTableBody .staff-remarks-input').forEach(inp => {
            inp.style.minWidth = `${w - 10}px`;
            inp.style.width = '100%';
        });
    }

    // 入力テーブル描画
    function renderInputTable() {
        const thead = document.getElementById('inputTableHead');
        const tbody = document.getElementById('inputTableBody');
        if (!thead || !tbody) return;

        const term = getTermInfo();
        const inputRemarksWidth = calcRemarksColWidth(staffList);

        const isSouth = (currentFloor === '南' || appConfig.deptId === 'south');

        let headHtml = `
            <tr>
                <th class="sticky-col-1" rowspan="2" title="不使用時にONにする（勤務表・出力から除外）">不使用</th>
                <th class="sticky-col-2" rowspan="2">氏名</th>
                <th class="prev-col-header" colspan="7">前ターム最終7日間実績</th>
                <th colspan="${NUM_DAYS}">当ターム（${term.title}）希望休・事前固定枠（🔒手動以外は変更不可）</th>
        `;

        if (isST) {
            // ★ ST専用ヘッダー列（所属階 1F/2F/3F/南 択一、早不可、スケ可、係長/主任/副主任 択一、0.5、専従、6連勤可、旧姓、備考）
            headHtml += `
                <th class="flag-col" rowspan="2" title="1階病棟所属（択一）" style="background:#e0f2fe; color:#0369a1; font-weight:700;">1F</th>
                <th class="flag-col" rowspan="2" title="2階病棟所属（択一）" style="background:#dcfce7; color:#15803d; font-weight:700;">2F</th>
                <th class="flag-col" rowspan="2" title="3階病棟所属（択一）" style="background:#fef3c7; color:#a16207; font-weight:700;">3F</th>
                <th class="flag-col" rowspan="2" title="南病棟所属（択一）" style="background:#fce7f3; color:#be185d; font-weight:700;">南</th>
                <th class="flag-col" rowspan="2" title="早番不可">早<br>不可</th>
                <th class="flag-col" rowspan="2" title="スケ可（各階毎日どちらか1名以上出勤）" style="background:#e0f2fe; color:#0369a1;">スケ<br>可</th>
                <th class="flag-col" rowspan="2" title="係長（役職は択一）" style="background:#fef3c7; color:#92400e;">係長</th>
                <th class="flag-col" rowspan="2" title="主任（役職は択一）" style="background:#fef9c3; color:#854d0e;">主任</th>
                <th class="flag-col" rowspan="2" title="副主任（役職は択一）" style="background:#e0f2fe; color:#0369a1;">副主任</th>
                <th class="flag-col" rowspan="2" title="0（実数合計計算時に0人で計算）" style="background:#fae8ff; color:#86198f; font-weight:800;">0</th>
                <th class="flag-col" rowspan="2" title="0.5（実数合計計算時に0.5人で計算）" style="background:#f3e8ff; color:#6b21a8; font-weight:800;">0.5</th>
                <th class="flag-col" rowspan="2" title="1年目スタッフ" style="background:#fef08a; color:#854d0e; font-weight:800;">1年目</th>
                <th class="flag-col" rowspan="2" title="専従" style="background:#dcfce7; color:#166534;">専従</th>
                <th class="flag-col" rowspan="2" title="6連勤例外許可" style="background:#fee2e2; color:#991b1b;">6連勤<br>可</th>
                <th class="flag-col" rowspan="2" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』入力、出勤人数・実数から除外）" style="background:#e2e8f0; color:#334155; font-weight:800;">休暇</th>
                <th class="flag-col" rowspan="2" title="改姓・旧姓（前タームの氏名）" style="background:#f1f5f9; color:#475569; min-width:80px;">旧姓</th>
                <th class="remarks-col" rowspan="2" title="委員会等のメモ（ExcelのAG列と自動連携）" style="background:#f8fafc; color:#1e293b; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none; white-space:nowrap;">備考（メモ）</th>
            `;
        } else if (isLife) {
            // ★ 生活期テーブル専用ヘッダー（PT/OT/ST, 係長/主任/副主任, 8時可, 訪問/通所/Cl1/Cl2/管理, ハ1〜ハ4, 0, 0.5）
            headHtml += `
                <th class="flag-col" rowspan="2" title="PT（択一）" style="background:#e0e7ff; color:#3730a3; font-weight:800;">PT</th>
                <th class="flag-col" rowspan="2" title="OT（択一）" style="background:#fae8ff; color:#86198f; font-weight:800;">OT</th>
                <th class="flag-col" rowspan="2" title="ST（択一）" style="background:#fce7f3; color:#9d174d; font-weight:800;">ST</th>
                <th class="flag-col" rowspan="2" title="係長（択一）" style="background:#fef3c7; color:#92400e; font-weight:800;">係長</th>
                <th class="flag-col" rowspan="2" title="主任（択一）" style="background:#fef9c3; color:#854d0e; font-weight:800;">主任</th>
                <th class="flag-col" rowspan="2" title="副主任（択一）" style="background:#e0f2fe; color:#0369a1; font-weight:800;">副主任</th>
                <th class="flag-col" rowspan="2" title="8時開始可能か（訪問のみ使用）" style="background:#e0f2fe; color:#0369a1; font-weight:800;">8時<br>可</th>
                <th class="flag-col" rowspan="2" title="訪問（土日休み固定、8時勤務あり）" style="background:#e0f2fe; color:#0369a1; font-weight:800;">訪問</th>
                <th class="flag-col" rowspan="2" title="通所（日曜日全員休み、平日は分散）" style="background:#fef3c7; color:#92400e; font-weight:800;">通所</th>
                <th class="flag-col" rowspan="2" title="Cl1（土日休み固定、集計除外）" style="background:#f1f5f9; color:#475569; font-weight:800;">Cl1</th>
                <th class="flag-col" rowspan="2" title="Cl2（日曜日全員休み、平日は分散）" style="background:#ffedd5; color:#c2410c; font-weight:800;">Cl2</th>
                <th class="flag-col" rowspan="2" title="管理（土日休み固定、集計除外）" style="background:#f3e8ff; color:#6b21a8; font-weight:800;">管理</th>
                <th class="flag-col" rowspan="2" title="ハ1（土日休み固定、1階へ実数0.5加算）" style="background:#dcfce7; color:#15803d; font-weight:800;">ハ1</th>
                <th class="flag-col" rowspan="2" title="ハ2（土日休み固定、2階へ実数0.5加算）" style="background:#dcfce7; color:#15803d; font-weight:800;">ハ2</th>
                <th class="flag-col" rowspan="2" title="ハ3（通所と同じ組み方、3階へ実数0.5加算）" style="background:#dcfce7; color:#15803d; font-weight:800;">ハ3</th>
                <th class="flag-col" rowspan="2" title="ハ南（通所と同じ組み方、南病棟へ実数0.5加算）" style="background:#fae8ff; color:#86198f; font-weight:800;">ハ南</th>
                <th class="flag-col" rowspan="2" title="0（実数計算で0人換算）" style="background:#f5d0fe; color:#701a75; font-weight:800;">0</th>
                <th class="flag-col" rowspan="2" title="0.5（実数計算で0.5人換算）" style="background:#e9d5ff; color:#581c87; font-weight:800;">0.5</th>
                                <th class="flag-col" rowspan="2" title="土日休（土日固定休み）" style="background:#dbeafe; color:#1e40af; font-weight:800;">土日休</th>
                <th class="flag-col" rowspan="2" title="日休（日曜日固定公休＋平日分散配置）" style="background:#fef3c7; color:#92400e; font-weight:800;">日休</th>
                <th class="flag-col" rowspan="2" title="6連勤例外許可" style="background:#fee2e2; color:#991b1b;">6連勤<br>可</th>
                <th class="flag-col" rowspan="2" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』入力、出勤人数・実数から除外）" style="background:#e2e8f0; color:#334155; font-weight:800;">休暇</th>
                <th class="flag-col" rowspan="2" title="改姓・旧姓（前タームの氏名）" style="background:#f1f5f9; color:#475569; min-width:80px;">旧姓</th>
                <th class="remarks-col" rowspan="2" title="メモ" style="background:#f8fafc; color:#1e293b; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none; white-space:nowrap;">備考（メモ）</th>
            `;
        } else {
            // 通常PT/OTテーブルヘッダー（南病棟はPT 2/3, OT 2/3と表記）
            headHtml += `
                <th class="flag-col" rowspan="2" title="8時開始可能か（1〜9番のみON）">8時<br>可</th>
                <th class="flag-col" rowspan="2" title="早番不可">早<br>不可</th>
                <th class="flag-col" rowspan="2" title="遅番不可">遅<br>不可</th>
                <th class="flag-col" rowspan="2" title="イブニング不可">E<br>不可</th>
                <th class="flag-col" rowspan="2" title="${isSouth ? 'PT 2 セクション' : 'PT A セクション（この中で出勤平均化）'}" style="background:#e0e7ff; color:#3730a3;">PT<br>${isSouth ? '2' : 'A'}</th>
                <th class="flag-col" rowspan="2" title="${isSouth ? 'PT 3 セクション' : 'PT B セクション（この中で出勤平均化）'}" style="background:#ede9fe; color:#5b21b6;">PT<br>${isSouth ? '3' : 'B'}</th>
                <th class="flag-col" rowspan="2" title="${isSouth ? 'OT 2 セクション' : 'OT A セクション（この中で出勤平均化）'}" style="background:#fae8ff; color:#86198f;">OT<br>${isSouth ? '2' : 'A'}</th>
                <th class="flag-col" rowspan="2" title="${isSouth ? 'OT 3 セクション' : 'OT B セクション（この中で出勤平均化）'}" style="background:#fce7f3; color:#9d174d;">OT<br>${isSouth ? '3' : 'B'}</th>
                <th class="flag-col" rowspan="2" title="スケ可（毎日2名以上必要・○のみ）" style="background:#e0f2fe; color:#0369a1;">スケ<br>可</th>
                <th class="flag-col" rowspan="2" title="係長（基本平日5連勤、不在時主任1名以上出勤）" style="background:#fef3c7; color:#92400e;">係長</th>
                <th class="flag-col" rowspan="2" title="主任（係長不在時に1名以上出勤）" style="background:#fef9c3; color:#854d0e;">主任</th>
                <th class="flag-col" rowspan="2" title="副主任（係長主任不在時A1名B1名出勤）" style="background:#e0f2fe; color:#0369a1;">副主任</th>
                <th class="flag-col" rowspan="2" title="0（実数合計計算時に0人で計算）" style="background:#fae8ff; color:#86198f; font-weight:800;">0</th>
                <th class="flag-col" rowspan="2" title="0.5（実数合計計算時に0.5人で計算）" style="background:#f3e8ff; color:#6b21a8; font-weight:800;">0.5</th>
                <th class="flag-col" rowspan="2" title="1年目スタッフ" style="background:#fef08a; color:#854d0e; font-weight:800;">1年目</th>
                <th class="flag-col" rowspan="2" title="専従（PT・OT・ST専従でその階3名以上出勤）" style="background:#dcfce7; color:#166534;">専従</th>
                <th class="flag-col" rowspan="2" title="6連勤例外許可（週6勤務＆6連勤を許容）" style="background:#fee2e2; color:#991b1b;">6連勤<br>可</th>
                <th class="flag-col" rowspan="2" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』入力、出勤人数・実数から除外）" style="background:#e2e8f0; color:#334155; font-weight:800;">休暇</th>
                <th class="flag-col" rowspan="2" title="改姓・旧姓（前タームの氏名）" style="background:#f1f5f9; color:#475569; min-width:80px;">旧姓</th>
                <th class="remarks-col" rowspan="2" title="委員会等のメモ（ExcelのAG列と自動連携）" style="background:#f8fafc; color:#1e293b; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none; white-space:nowrap;">備考（メモ）</th>
            `;
        }
        headHtml += `
            </tr>
            <tr>
        `;
        // ★ ユーザー指示 (ver.37.1): 前ターム最終7日間のヘッダーを「前7〜前1」ではなく実日付（例: 第11タームなら 12/30〜1/5）＋曜日で表示
        const prevWeekdays = ['日', '月', '火', '水', '木', '金', '土'];
        const firstDateObj = (term && term.dates && term.dates[0] && term.dates[0].dateObj)
            ? new Date(term.dates[0].dateObj.getTime())
            : new Date((document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01') + 'T00:00:00');
        for (let pOffset = 7; pOffset >= 1; pOffset--) {
            const pd = new Date(firstDateObj.getTime());
            pd.setDate(pd.getDate() - pOffset);
            const pm = pd.getMonth() + 1;
            const pday = pd.getDate();
            const pw = prevWeekdays[pd.getDay()];
            const pColorStyle = pd.getDay() === 0 ? 'color:#dc2626;' : (pd.getDay() === 6 ? 'color:#2563eb;' : '');
            headHtml += `<th class="prev-col-header" title="前ターム実績 (${pm}/${pday} ${pw})" style="${pColorStyle}"><div class="day-label">${pm}/${pday}</div><div class="day-weekday"><small>${pw}</small></div></th>`;
        }

        for (let d = 0; d < NUM_DAYS; d++) {
            const di = term.dates[d];
            const cls = di.wIdx === 5 ? 'header-sat' : ((di.wIdx === 6 || di.isHoliday) ? 'header-sun' : '');
            const thickCls = getDayBorderClass(d);
            headHtml += `<th class="${cls} ${thickCls} header-day-col col-day-fixed" style="width:52px; min-width:52px; max-width:52px;" title="${di.label} (${di.weekday})${di.isHoliday ? ' 祝日' : ''}">
                <div class="day-label">${di.label}</div>
                <div class="day-weekday"><small>${di.weekday}</small></div>
                ${renderDayOffsetCtrl(d)}
            </th>`;
        }
        headHtml += `</tr>`;
        thead.innerHTML = headHtml;

        let bodyHtml = '';
        staffList.forEach((staff, sIdx) => {
            const zebraCls = (sIdx % 2 === 1) ? 'staff-zebra-even' : '';
            const rowClass = [staff.isUnused ? 'row-unused' : '', zebraCls].filter(Boolean).join(' ');
            bodyHtml += `<tr class="${rowClass}" draggable="true" data-s="${sIdx}" style="cursor:move;">`;
            bodyHtml += `<td class="sticky-col-1 text-center" style="padding:2px;">
                <label class="toggle-switch" title="不使用（ONで勤務表・出力から除外）">
                    <input type="checkbox" ${staff.isUnused ? 'checked' : ''} data-unused="true" data-s="${sIdx}">
                    <span class="toggle-slider danger-slider"></span>
                </label>
            </td>`;
            bodyHtml += `<td class="sticky-col-2">
                <input type="text" class="staff-name-input" value="${escapeHtmlText(staff.name)}" data-s="${sIdx}" style="width:100%; border:none; background:transparent; font-weight:600; outline:none;">
            </td>`;

            // 前7日間
            for (let p = 0; p < 7; p++) {
                const val = extractCellSymbol(staff.prevDays ? staff.prevDays[p] : '');
                let specialCls = '';
                if (val === '早' || val === 'ハヤ') specialCls = ' cell-special-early';
                else if (val === '遅') specialCls = ' cell-special-late';
                else if (val === 'E') specialCls = ' cell-special-eve';
                else if (val === '8時') specialCls = ' cell-special-h8';
                bodyHtml += `<td class="day-cell prev-col-cell${specialCls}" data-sym="${val}" data-type="prev" data-s="${sIdx}" data-p="${p}">${val}</td>`;
            }

            // 当ターム 1日〜28日
            const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
            for (let d = 0; d < NUM_DAYS; d++) {
                const val = extractCellSymbol(staff.days ? staff.days[d] : '');
                const isRef = isRefreshHolidaySymbol(val);
                // ★ ユーザー指示: リフレッシュ休暇「上1〜5」「下1〜3」はいかなる場合も赤字固定にせず通常黒字（編集自由）！
                const isFixed = (val && !isRef) ? true : false;
                const cls = isFixed ? 'day-cell fixed-cell' : (val ? 'day-cell auto-ref-cell' : 'day-cell');
                const thickCls = getDayBorderClass(d);
                const lockTitle = isFixed ? `事前固定枠: ${val}（自動上書きロック中）` : (val ? `自動配分リフ: ${val}（編集・変更自由）` : 'クリックで記号入力');
                let specialCls = '';
                if (val === '早' || val === 'ハヤ') specialCls = ' cell-special-early';
                else if (val === '遅') specialCls = ' cell-special-late';
                else if (val === 'E') specialCls = ' cell-special-eve';
                else if (val === '8時') specialCls = ' cell-special-h8';
                bodyHtml += `<td class="${cls} ${thickCls}${specialCls}" data-sym="${val}" data-type="day" data-s="${sIdx}" data-d="${d}" title="${lockTitle}">${val}</td>`;
            }

            // 28日の右側: 属性フラグトグルスイッチ群
            if (isST) {
                // ★ ST専用フラグ列
                bodyHtml += `
                    <td class="flag-col" style="background:#f0f9ff;">
                        <label class="toggle-switch" title="1F所属（択一）">
                            <input type="checkbox" ${staff.floor === '1F' ? 'checked' : ''} data-floor="1F" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0fdf4;">
                        <label class="toggle-switch" title="2F所属（択一）">
                            <input type="checkbox" ${staff.floor === '2F' ? 'checked' : ''} data-floor="2F" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fefce8;">
                        <label class="toggle-switch" title="3F所属（択一）">
                            <input type="checkbox" ${staff.floor === '3F' ? 'checked' : ''} data-floor="3F" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fdf2f8;">
                        <label class="toggle-switch" title="南所属（択一）">
                            <input type="checkbox" ${staff.floor === '南' ? 'checked' : ''} data-floor="南" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col">
                        <label class="toggle-switch" title="早番不可">
                            <input type="checkbox" ${staff.noEarly ? 'checked' : ''} data-flag="noEarly" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0f9ff;">
                        <label class="toggle-switch" title="スケ可">
                            <input type="checkbox" ${staff.canSched ? 'checked' : ''} data-flag="canSched" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fefce8;">
                        <label class="toggle-switch" title="係長（択一）">
                            <input type="checkbox" ${staff.isSectionChief ? 'checked' : ''} data-flag="isSectionChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef9c3;">
                        <label class="toggle-switch" title="主任（択一）">
                            <input type="checkbox" ${staff.isChief ? 'checked' : ''} data-flag="isChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#e0f2fe;">
                        <label class="toggle-switch" title="副主任（択一）">
                            <input type="checkbox" ${staff.isSubChief ? 'checked' : ''} data-flag="isSubChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fae8ff;">
                        <label class="toggle-switch" title="0（実数計算で0人換算）">
                            <input type="checkbox" ${staff.isZeroCount ? 'checked' : ''} data-flag="isZeroCount" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f3e8ff;">
                        <label class="toggle-switch" title="0.5（実数計算で0.5人換算）">
                            <input type="checkbox" ${staff.isHalf ? 'checked' : ''} data-flag="isHalf" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef08a;">
                        <label class="toggle-switch" title="1年目スタッフ">
                            <input type="checkbox" ${staff.isFirstYear ? 'checked' : ''} data-flag="isFirstYear" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0fdf4;">
                        <label class="toggle-switch" title="専従">
                            <input type="checkbox" ${staff.isFullTime ? 'checked' : ''} data-flag="isFullTime" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef2e2;">
                        <label class="toggle-switch" title="6連勤可">
                            <input type="checkbox" ${staff.allow6Consec ? 'checked' : ''} data-flag="allow6Consec" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f1f5f9;">
                        <label class="toggle-switch" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』、人数・実数から除外）">
                            <input type="checkbox" ${staff.isLongLeave ? 'checked' : ''} data-flag="isLongLeave" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f8fafc; padding:2px;">
                        <input type="text" class="staff-prevname-input" data-s="${sIdx}" value="${escapeHtmlText(staff.prevName || '')}" placeholder="旧姓" title="改姓前の前ターム氏名を入力すると過去履歴が引き継がれます" style="width:100%; border:1px solid #cbd5e1; border-radius:3px; padding:2px 4px; font-size:0.75rem; text-align:center;">
                    </td>
                    <td class="remarks-col" style="padding:2px 4px; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none;">
                        <input type="text" class="staff-remarks-input" data-s="${sIdx}" value="${escapeHtmlText(staff.remarks || '')}" placeholder="委員会・用事等のメモ" style="width:100%; min-width:${inputRemarksWidth - 10}px; border:1px solid #cbd5e1; border-radius:3px; padding:2px 6px; font-size:0.78rem; background:white;">
                    </td>
                `;
            } else if (isLife) {
                // ★ 生活期テーブル専用行セル（PT/OT/ST, 係長/主任/副主任, 訪問/通所/Cl1/Cl2/管理, ハ1〜ハ南, 0, 0.5）
                // 1. 職種（PT/OT/ST: 択一）
                bodyHtml += `
                    <td class="flag-col" style="background:#eef2ff;">
                        <label class="toggle-switch" title="PT">
                            <input type="checkbox" ${staff.jobTitle === 'PT' ? 'checked' : ''} data-life-job="PT" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fdf4ff;">
                        <label class="toggle-switch" title="OT">
                            <input type="checkbox" ${staff.jobTitle === 'OT' ? 'checked' : ''} data-life-job="OT" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fff1f2;">
                        <label class="toggle-switch" title="ST">
                            <input type="checkbox" ${staff.jobTitle === 'ST' ? 'checked' : ''} data-life-job="ST" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fffbeb;">
                        <label class="toggle-switch" title="係長">
                            <input type="checkbox" ${staff.isSectionChief ? 'checked' : ''} data-life-role="isSectionChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fefce8;">
                        <label class="toggle-switch" title="主任">
                            <input type="checkbox" ${staff.isChief ? 'checked' : ''} data-life-role="isChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0f9ff;">
                        <label class="toggle-switch" title="副主任">
                            <input type="checkbox" ${staff.isSubChief ? 'checked' : ''} data-life-role="isSubChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#e0f2fe;">
                        <label class="toggle-switch" title="8時開始可能か（訪問のみ使用）">
                            <input type="checkbox" ${staff.can8 ? 'checked' : ''} data-flag="can8" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                `;

                // 2. 生活期業務（訪問・通所・Cl1・Cl2・管理: 択一）
                const lifeSecs = ['訪問', '通所', 'Cl1', 'Cl2', '管理'];
                lifeSecs.forEach(secName => {
                    bodyHtml += `
                        <td class="flag-col" style="background:#f8fafc;">
                            <label class="toggle-switch" title="${secName}">
                                <input type="checkbox" ${staff.lifeSection === secName ? 'checked' : ''} data-life-section="${secName}" data-s="${sIdx}">
                                <span class="toggle-slider"></span>
                            </label>
                        </td>
                    `;
                });

                // 3. ハセクション（ハ1・ハ2・ハ3・ハ4: 択一）
                const haSecs = ['ハ1', 'ハ2', 'ハ3', 'ハ南'];
                haSecs.forEach(haName => {
                    bodyHtml += `
                        <td class="flag-col" style="background:#f0fdf4;">
                            <label class="toggle-switch" title="${haName}">
                                <input type="checkbox" ${(staff.haSection === haName || (haName === 'ハ南' && staff.haSection === 'ハ4')) ? 'checked' : ''} data-ha-section="${haName}" data-s="${sIdx}">
                                <span class="toggle-slider"></span>
                            </label>
                        </td>
                    `;
                });
                bodyHtml += `
                    <td class="flag-col" style="background:#fae8ff;">
                        <label class="toggle-switch" title="0（実数計算で0人換算）">
                            <input type="checkbox" ${staff.isZeroCount ? 'checked' : ''} data-flag="isZeroCount" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f3e8ff;">
                        <label class="toggle-switch" title="0.5（実数計算で0.5人換算）">
                            <input type="checkbox" ${staff.isHalf ? 'checked' : ''} data-flag="isHalf" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                                        <td class="flag-col" style="background:#eff6ff;">
                        <label class="toggle-switch" title="土日休">
                            <input type="checkbox" ${staff.isSatSunOff ? 'checked' : ''} data-off-type="satSun" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fefce8;">
                        <label class="toggle-switch" title="日休">
                            <input type="checkbox" ${staff.isSunOff ? 'checked' : ''} data-off-type="sunOnly" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef2e2;">
                        <label class="toggle-switch" title="6連勤可">
                            <input type="checkbox" ${staff.allow6Consec ? 'checked' : ''} data-flag="allow6Consec" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f1f5f9;">
                        <label class="toggle-switch" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』、人数・実数から除外）">
                            <input type="checkbox" ${staff.isLongLeave ? 'checked' : ''} data-flag="isLongLeave" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f8fafc; padding:2px;">
                        <input type="text" class="staff-prevname-input" data-s="${sIdx}" value="${escapeHtmlText(staff.prevName || '')}" placeholder="旧姓" style="width:100%; border:1px solid #cbd5e1; border-radius:3px; padding:2px 4px; font-size:0.75rem; text-align:center;">
                    </td>
                    <td class="remarks-col" style="padding:2px 4px; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none;">
                        <input type="text" class="staff-remarks-input" data-s="${sIdx}" value="${escapeHtmlText(staff.remarks || '')}" placeholder="メモ" style="width:100%; min-width:${inputRemarksWidth - 10}px; border:1px solid #cbd5e1; border-radius:3px; padding:2px 6px; font-size:0.78rem; background:white;">
                    </td>
                `;
            } else {
                bodyHtml += `
                    <td class="flag-col">
                        <label class="toggle-switch">
                            <input type="checkbox" ${staff.can8 ? 'checked' : ''} data-flag="can8" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col">
                        <label class="toggle-switch">
                            <input type="checkbox" ${staff.noEarly ? 'checked' : ''} data-flag="noEarly" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col">
                        <label class="toggle-switch">
                            <input type="checkbox" ${staff.noLate ? 'checked' : ''} data-flag="noLate" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col">
                        <label class="toggle-switch">
                            <input type="checkbox" ${staff.noEve ? 'checked' : ''} data-flag="noEve" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#eef2ff;">
                        <label class="toggle-switch" title="${isSouth ? 'PT 2 セクション' : 'PT A セクション'}">
                            <input type="checkbox" ${(staff.section === 'PT A' || (isSouth && (staff.section === 'PT 2' || staff.section === 'PT A'))) ? 'checked' : ''} data-section="${isSouth ? 'PT 2' : 'PT A'}" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f5f3ff;">
                        <label class="toggle-switch" title="${isSouth ? 'PT 3 セクション' : 'PT B セクション'}">
                            <input type="checkbox" ${(staff.section === 'PT B' || (isSouth && (staff.section === 'PT 3' || staff.section === 'PT B'))) ? 'checked' : ''} data-section="${isSouth ? 'PT 3' : 'PT B'}" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#faf5ff;">
                        <label class="toggle-switch" title="${isSouth ? 'OT 2 セクション' : 'OT A セクション'}">
                            <input type="checkbox" ${(staff.section === 'OT A' || (isSouth && (staff.section === 'OT 2' || staff.section === 'OT A'))) ? 'checked' : ''} data-section="${isSouth ? 'OT 2' : 'OT A'}" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fdf2f8;">
                        <label class="toggle-switch" title="${isSouth ? 'OT 3 セクション' : 'OT B セクション'}">
                            <input type="checkbox" ${(staff.section === 'OT B' || (isSouth && (staff.section === 'OT 3' || staff.section === 'OT B'))) ? 'checked' : ''} data-section="${isSouth ? 'OT 3' : 'OT B'}" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0f9ff;">
                        <label class="toggle-switch">
                            <input type="checkbox" ${staff.canSched ? 'checked' : ''} data-flag="canSched" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fefce8;">
                        <label class="toggle-switch" title="係長">
                            <input type="checkbox" ${staff.isSectionChief ? 'checked' : ''} data-flag="isSectionChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef9c3;">
                        <label class="toggle-switch" title="主任">
                            <input type="checkbox" ${staff.isChief ? 'checked' : ''} data-flag="isChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#e0f2fe;">
                        <label class="toggle-switch" title="副主任">
                            <input type="checkbox" ${staff.isSubChief ? 'checked' : ''} data-flag="isSubChief" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fae8ff;">
                        <label class="toggle-switch" title="0（実数計算で0人換算）">
                            <input type="checkbox" ${staff.isZeroCount ? 'checked' : ''} data-flag="isZeroCount" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f3e8ff;">
                        <label class="toggle-switch" title="0.5（実数計算で0.5人換算）">
                            <input type="checkbox" ${staff.isHalf ? 'checked' : ''} data-flag="isHalf" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef08a;">
                        <label class="toggle-switch" title="1年目スタッフ">
                            <input type="checkbox" ${staff.isFirstYear ? 'checked' : ''} data-flag="isFirstYear" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f0fdf4;">
                        <label class="toggle-switch" title="専従">
                            <input type="checkbox" ${staff.isFullTime ? 'checked' : ''} data-flag="isFullTime" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#fef2e2;">
                        <label class="toggle-switch" title="6連勤可">
                            <input type="checkbox" ${staff.allow6Consec ? 'checked' : ''} data-flag="allow6Consec" data-s="${sIdx}">
                            <span class="toggle-slider danger-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f1f5f9;">
                        <label class="toggle-switch" title="休暇（育休・産休・傷病休暇：自動作成で全日『ー』、人数・実数から除外）">
                            <input type="checkbox" ${staff.isLongLeave ? 'checked' : ''} data-flag="isLongLeave" data-s="${sIdx}">
                            <span class="toggle-slider"></span>
                        </label>
                    </td>
                    <td class="flag-col" style="background:#f8fafc; padding:2px;">
                        <input type="text" class="staff-prevname-input" data-s="${sIdx}" value="${escapeHtmlText(staff.prevName || '')}" placeholder="旧姓" title="改姓前の前ターム氏名を入力すると過去履歴が引き継がれます" style="width:100%; border:1px solid #cbd5e1; border-radius:3px; padding:2px 4px; font-size:0.75rem; text-align:center;">
                    </td>
                    <td class="remarks-col" style="padding:2px 4px; min-width:${inputRemarksWidth}px; width:${inputRemarksWidth}px; max-width:none;">
                        <input type="text" class="staff-remarks-input" data-s="${sIdx}" value="${escapeHtmlText(staff.remarks || '')}" placeholder="委員会・用事等のメモ" style="width:100%; min-width:${inputRemarksWidth - 10}px; border:1px solid #cbd5e1; border-radius:3px; padding:2px 6px; font-size:0.78rem; background:white;">
                    </td>
                `;
            }

            bodyHtml += `</tr>`;
        });

        // ★「1階」「2階」「3階」「南」のテーブルの最下部にSTのスタッフ名と勤務を確認できるように表示
        // ★ STカラー（ピンク/ローズ系）を全階共通で適用
        if (!isST && currentFloor && linkedStStaffData && linkedStStaffData.staffList && linkedStStaffData.staffList.length > 0) {
            bodyHtml += `
                <tr style="background:#fce7f3; border-top: 3px solid #db2777;">
                    <th colspan="${NUM_DAYS + 26}" style="text-align:left; padding:8px 12px; font-size:0.85rem; font-weight:800; color:#9d174d; letter-spacing:0.03em;">
                        【${currentFloor} 所属 STスタッフ】
                    </th>
                </tr>
            `;

            linkedStStaffData.staffList.forEach((st, stIdx) => {
                const rowData = linkedStStaffData.grid[stIdx] || [];

                bodyHtml += `<tr class="st-linked-row" style="background:#fff5f8 !important; color:#334155; opacity:0.95;">`;
                bodyHtml += `<td class="sticky-col-1 font-mono" style="background:#fff5f8 !important; color:#9d174d !important; font-weight:800;">ST-${stIdx + 1}</td>`;
                bodyHtml += `<td class="sticky-col-2 border-thick-right" style="background:#fff5f8 !important; color:#9d174d !important; font-weight:700; text-align:left; padding-left:8px;">
                    ${escapeHtmlText(st.name)}
                    ${st.prevName ? `<span style="font-size:0.7rem; color:#64748b;">(${escapeHtmlText(st.prevName)})</span>` : ''}
                    <span style="font-size:0.65rem; background:#fbcfe8; color:#9d174d; padding:1px 5px; border-radius:3px; margin-left:4px; font-weight:700;">${st.floor}</span>
                </td>`;

                // ★ ver.38.0修正: POの前ターム最終7日間実績（7列）と完全に列位置を一致させる（旧5列による2日ズレを解消）
                const stPrev = Array.isArray(st.prevDays) ? st.prevDays : [];
                const stPrev7 = stPrev.length >= 7 ? stPrev.slice(-7) : [...new Array(7 - stPrev.length).fill(''), ...stPrev];
                for (let p = 0; p < 7; p++) {
                    const pVal = stPrev7[p] || '-';
                    bodyHtml += `<td class="prev-col-cell text-center" style="background:#fff5f8; color:#94a3b8; font-size:0.8rem;">${escapeHtmlText(pVal)}</td>`;
                }

                // 当ターム 1日〜28日
                for (let d = 0; d < NUM_DAYS; d++) {
                    const c = rowData[d] || { symbol: '' };
                    const sym = c.symbol ? c.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                    const thickCls = getDayBorderClass(d);

                    // ★ 事前固定希望（本人が希望入力した枠）のみ赤字・太字（fixed-cell）！自動生成された公休等は通常文字
                    const originalWish = (st.days && st.days[d]) ? st.days[d] : '';
                    const isRef = isRefreshHolidaySymbol(sym) || isRefreshHolidaySymbol(originalWish);
                    const isCellFixed = !isRef && !!(
                        (originalWish !== '' && originalWish === sym) ||
                        (c && c.isFixed && originalWish !== '')
                    );
                    const cellCls = isCellFixed ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                    const cellTitle = isCellFixed
                        ? `STスタッフ（事前固定希望）: ${escapeHtmlText(st.name)} / ${sym}`
                        : `STスタッフ（自動配置）: ${escapeHtmlText(st.name)} / ${sym}`;

                    bodyHtml += `<td class="${thickCls} ${cellCls}" style="text-align:center; font-size:0.85rem; background:#fff5f8;" title="${cellTitle}">${sym}</td>`;
                }

                // 右側フラグ列（17列分）
                bodyHtml += `<td class="flag-col" colspan="17" style="background:#fff5f8; color:#9d174d; font-size:0.75rem; text-align:left; padding:2px 8px; font-weight:600;">ST専用テーブル連携（参照のみ）</td>`;
                bodyHtml += `</tr>`;
            });
        }

        tbody.innerHTML = bodyHtml;

        // ★ ユーザー指示: 希望入力画面でスタッフの並び替え（ドラッグ＆ドロップ）
        let draggedIndex = null;
        tbody.querySelectorAll('tr[draggable="true"]').forEach(row => {
            row.addEventListener('dragstart', (e) => {
                draggedIndex = parseInt(row.dataset.s, 10);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', draggedIndex);
                row.classList.add('dragging-row');
            });

            row.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                row.classList.add('drag-over-row');
            });

            row.addEventListener('dragleave', () => {
                row.classList.remove('drag-over-row');
            });

            row.addEventListener('drop', (e) => {
                e.preventDefault();
                row.classList.remove('drag-over-row');
                const targetIndex = parseInt(row.dataset.s, 10);
                if (draggedIndex !== null && targetIndex !== null && draggedIndex !== targetIndex) {
                    pushHistory();
                    const movedItem = staffList.splice(draggedIndex, 1)[0];
                    staffList.splice(targetIndex, 0, movedItem);
                    // No再付番（idを1〜Nに整列）
                    staffList.forEach((st, idx) => {
                        st.id = idx + 1;
                    });
                    saveCurrentTermToStorage();
                    renderInputTable();
                    showToast(`📋 スタッフの並び順を更新しました（No.${draggedIndex + 1} ➔ No.${targetIndex + 1}）`);
                }
            });

            row.addEventListener('dragend', () => {
                row.classList.remove('dragging-row');
                tbody.querySelectorAll('.drag-over-row').forEach(r => r.classList.remove('drag-over-row'));
                draggedIndex = null;
            });
        });


        attachInputTableEvents();
    }

    function attachInputTableEvents() {
        document.querySelectorAll('.staff-name-input').forEach(input => {
            input.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const newName = cleanTextValue(e.target.value) || `スタッフ ${String(s + 1).padStart(2, '0')}`;
                if (staffList[s] && staffList[s].name !== newName) {
                    pushHistory();
                    staffList[s].name = newName;
                    e.target.value = newName;
                    saveStaffMaster();
                    saveCurrentTermToStorage();
                    scheduleCloudSync(50);
                }
            });
        });

        document.querySelectorAll('.staff-prevname-input').forEach(input => {
            input.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                if (staffList[s]) {
                    pushHistory();
                    staffList[s].prevName = cleanTextValue(e.target.value);
                    e.target.value = staffList[s].prevName;
                    saveStaffMaster();
                    saveCurrentTermToStorage();
                }
            });
        });

        document.querySelectorAll('.staff-remarks-input').forEach(input => {
            input.addEventListener('input', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                if (staffList[s]) {
                    staffList[s].remarks = e.target.value;
                    syncInputRemarksColumnWidth();
                }
            });
            input.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                if (staffList[s]) {
                    pushHistory();
                    staffList[s].remarks = cleanTextValue(e.target.value);
                    e.target.value = staffList[s].remarks;
                    syncInputRemarksColumnWidth();
                    saveStaffMaster();
                    saveCurrentTermToStorage();
                    if (lastSolveResult && lastSolveResult.grid) {
                        renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
                    }
                }
            });
        });

        // 不使用トグルのイベント（変更後に必ずマスター＆ターム保存！）
                // ★ 土日休・日休の排他トグル処理（生活期・ST共通）
        document.querySelectorAll('input[type="checkbox"][data-off-type]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const offType = e.target.dataset.offType;
                if (!staffList[s]) return;
                pushHistory();
                if (offType === 'satSun') {
                    staffList[s].isSatSunOff = e.target.checked;
                    if (staffList[s].isSatSunOff) {
                        staffList[s].isSunOff = false;
                    }
                } else if (offType === 'sunOnly') {
                    staffList[s].isSunOff = e.target.checked;
                    if (staffList[s].isSunOff) {
                        staffList[s].isSatSunOff = false;
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
                renderInputTable();
            });
        });

        document.querySelectorAll('input[type="checkbox"][data-unused]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                pushHistory();
                staffList[s].isUnused = e.target.checked;
                const tr = e.target.closest('tr');
                if (tr) {
                    if (e.target.checked) tr.classList.add('row-unused');
                    else tr.classList.remove('row-unused');
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // 所属フロア排他トグルのイベント（1F/2F/3F/南は択一排他制御＋変更後に必ずマスター＆ターム保存！）
        document.querySelectorAll('input[type="checkbox"][data-floor]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const floor = e.target.dataset.floor;
                pushHistory();
                if (e.target.checked) {
                    staffList[s].floor = floor;
                    document.querySelectorAll(`input[type="checkbox"][data-floor][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                } else {
                    if (staffList[s].floor === floor) {
                        staffList[s].floor = '';
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // セクション排他トグルのイベント（変更後に必ずマスター＆ターム保存！）
        document.querySelectorAll('input[type="checkbox"][data-section]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const sec = e.target.dataset.section;
                pushHistory();
                if (e.target.checked) {
                    staffList[s].section = sec;
                    document.querySelectorAll(`input[type="checkbox"][data-section][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                } else {
                    if (staffList[s].section === sec) {
                        staffList[s].section = '';
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // 各属性フラグトグルのイベント（「係長」「主任」「副主任」は択一排他制御＋変更後に必ず保存！）
        const exclusiveRoleFlags = ['isSectionChief', 'isChief', 'isSubChief'];
        document.querySelectorAll('input[type="checkbox"][data-flag]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const flag = e.target.dataset.flag;
                pushHistory();
                staffList[s][flag] = e.target.checked;

                // ★「係長」「主任」「副主任」は択一（1人が複数役職を同時に持たない）
                if (e.target.checked && exclusiveRoleFlags.includes(flag)) {
                    exclusiveRoleFlags.forEach(otherFlag => {
                        if (otherFlag !== flag) {
                            staffList[s][otherFlag] = false;
                            const otherChk = document.querySelector(`input[type="checkbox"][data-flag="${otherFlag}"][data-s="${s}"]`);
                            if (otherChk) otherChk.checked = false;
                        }
                    });
                }

                // ★「0」と「0.5」は択一排他制御
                if (e.target.checked && flag === 'isZeroCount') {
                    staffList[s].isHalf = false;
                    const halfChk = document.querySelector(`input[type="checkbox"][data-flag="isHalf"][data-s="${s}"]`);
                    if (halfChk) halfChk.checked = false;
                } else if (e.target.checked && flag === 'isHalf') {
                    staffList[s].isZeroCount = false;
                    const zeroChk = document.querySelector(`input[type="checkbox"][data-flag="isZeroCount"][data-s="${s}"]`);
                    if (zeroChk) zeroChk.checked = false;
                }

                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // ★ 生活期 職種択一排他制御（PT・OT・ST）
        document.querySelectorAll('input[type="checkbox"][data-life-job]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const job = e.target.dataset.lifeJob;
                pushHistory();
                if (e.target.checked) {
                    staffList[s].jobTitle = job;
                    document.querySelectorAll(`input[type="checkbox"][data-life-job][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                } else {
                    if (staffList[s].jobTitle === job) {
                        staffList[s].jobTitle = '';
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // ★ 生活期 役職択一排他制御（係長・主任・副主任）
        document.querySelectorAll('input[type="checkbox"][data-life-role]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const role = e.target.dataset.lifeRole;
                pushHistory();
                staffList[s].isSectionChief = false;
                staffList[s].isChief = false;
                staffList[s].isSubChief = false;
                if (e.target.checked) {
                    staffList[s][role] = true;
                    document.querySelectorAll(`input[type="checkbox"][data-life-role][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // ★ 生活期セクション択一排他制御（訪問・通所・Cl1・Cl2・管理）
        document.querySelectorAll('input[type="checkbox"][data-life-section]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const sec = e.target.dataset.lifeSection;
                pushHistory();
                if (e.target.checked) {
                    staffList[s].lifeSection = sec;
                    document.querySelectorAll(`input[type="checkbox"][data-life-section][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                } else {
                    if (staffList[s].lifeSection === sec) {
                        staffList[s].lifeSection = '';
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        // ★ 生活期 ハセクション択一排他制御（ハ1・ハ2・ハ3・ハ4）
        document.querySelectorAll('input[type="checkbox"][data-ha-section]').forEach(chk => {
            chk.addEventListener('change', (e) => {
                const s = parseInt(e.target.dataset.s, 10);
                const ha = e.target.dataset.haSection;
                pushHistory();
                if (e.target.checked) {
                    staffList[s].haSection = ha;
                    document.querySelectorAll(`input[type="checkbox"][data-ha-section][data-s="${s}"]`).forEach(other => {
                        if (other !== e.target) other.checked = false;
                    });
                } else {
                    if (staffList[s].haSection === ha) {
                        staffList[s].haSection = '';
                    }
                }
                saveStaffMaster();
                saveCurrentTermToStorage();
            });
        });

        document.querySelectorAll('#inputTableBody .day-cell').forEach(cell => {
            cell.addEventListener('click', (e) => {
                const s = parseInt(cell.dataset.s, 10);
                const type = cell.dataset.type;

                // ★ ユーザー指示: コピペモード時のクリックは「セルの選択（フォーカス）」のみ！
                // セルクリックでの勝手なコピーや貼り付けは完全廃止し、Excel同様に Ctrl+C でコピー、Ctrl+V で貼り付けを行う
                if (isCopyMode) {
                    if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
                    selectedCopyCell = cell;
                    cell.classList.add('copy-selected-cell');
                    // パレット記号等の直接入力を阻止
                    return;
                }

                let newSym = getActivePaletteSymbol(false);
                if (currentSelectedSymbol === 'CLEAR') {
                    newSym = '';
                }

                // ★ P（プロテクト）ボタン選択時の処理
                if (currentSelectedSymbol === 'P') {
                    if (type === 'day') {
                        const d = parseInt(cell.dataset.d, 10);
                        const oldSym = staffList[s].days[d];
                        pushHistory();
                        if (oldSym) {
                            staffList[s].days[d] = '';
                            cell.textContent = '';
                            cell.classList.remove('fixed-cell');
                            showToast(`🔓 No.${staffList[s].id} の固定枠を解除しました`);
                        } else {
                            staffList[s].days[d] = '○';
                            cell.textContent = '○';
                            cell.classList.add('fixed-cell');
                            showToast(`🛡️ No.${staffList[s].id} を事前固定「○」（赤字保護）に設定しました`);
                        }
                        saveCurrentTermToStorage(); // ★ Pトグル変更時も即時自動保存！
                    }
                    return;
                }

                if (type === 'prev') {
                    const p = parseInt(cell.dataset.p, 10);
                    if (staffList[s].prevDays[p] !== newSym) {
                        pushHistory();
                        staffList[s].prevDays[p] = newSym;
                        cell.textContent = newSym;
                        saveCurrentTermToStorage(); // ★ 前月実績変更時も即時自動保存！
                    }
                } else if (type === 'day') {
                    const d = parseInt(cell.dataset.d, 10);
                    const oldSym = staffList[s].days[d];
                    if (oldSym !== newSym) {
                        const applyEdit = () => {
                            pushHistory();
                            staffList[s].days[d] = newSym;
                            cell.textContent = newSym;

                            if (newSym) {
                                cell.classList.add('fixed-cell');
                                cell.title = `事前固定枠: ${newSym}（自動上書きロック中）`;
                            } else {
                                cell.classList.remove('fixed-cell');
                                cell.title = 'クリックで記号入力';
                            }

                            const hasHighlights = document.querySelectorAll('#inputTableBody .conflict-highlight').length > 0;
                            const hasBanner = document.getElementById('conflictAlertBanner')?.classList.contains('show');
                            if (hasHighlights || hasBanner) {
                                checkInputConstraints(false);
                            }
                            saveCurrentTermToStorage(); // ★ セル編集時も即時自動保存！
                        };

                        if (oldSym && oldSym !== '') {
                            const term = getTermInfo();

                            const dateInfo = term.dates[d];
                            const staff = staffList[s];
                            showConfirmEditFixedModal({
                                staffId: staff.id,
                                staffName: staff.name,
                                dateLabel: `${dateInfo.label} (${dateInfo.weekday})`,
                                oldSym: oldSym,
                                newSym: newSym || '（消去）'
                            }, applyEdit);
                        } else {
                            applyEdit();
                        }
                    }
                }
            });
        });
    }

    // ==========================================
    // 入力シート用 障壁・制約違反ハイライト制御
    // ==========================================
    function applyConflictHighlights(conflictCells, errors = []) {
        clearConflictHighlights();

        if (!conflictCells || conflictCells.length === 0) return;

        conflictCells.forEach(item => {
            const cell = document.querySelector(`td[data-type="day"][data-s="${item.staffIndex}"][data-d="${item.dayIndex}"]`);
            if (cell) {
                cell.classList.add('conflict-highlight');
                cell.setAttribute('data-conflict-reason', item.reason || '障壁箇所');
                cell.title = `⚠️ 【障壁箇所】${item.reason || '制約の衝突原因となっています'}`;
            }
        });

        const banner = document.getElementById('conflictAlertBanner');
        if (banner) {
            banner.classList.add('show');
            const errList = errors && errors.length > 0
                ? `<ul style="font-size:0.8rem; color:#1e293b; margin:4px 0 0 0; padding-left:18px; max-height:100px; overflow-y:auto;">
                    ${errors.slice(0, 8).map(e => `<li>${e}</li>`).join('')}
                    ${errors.length > 8 ? `<li style="color:#64748b; font-style:italic;">...他 ${errors.length - 8} 件</li>` : ''}
                   </ul>`
                : '';
            banner.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:flex-start; width:100%;">
                    <div style="display:flex; align-items:flex-start; gap:10px;">
                        <span style="font-size:1.4rem;">ℹ️</span>
                        <div>
                            <strong style="color:#1e3a8a;">障壁・制約違反箇所（薄いブルーの網掛けセル: ${conflictCells.length}箇所）を特定しました</strong>
                            <div style="font-size:0.82rem; color:#2563eb; margin-top:2px;">
                                該当セルをクリックして修正してください。条件が解決すると網掛けは自動的に消えます。（最終判断としてこのまま生成・終了することも可能です）
                            </div>
                            ${errList}
                        </div>
                    </div>
                    <button class="btn btn-outline" style="font-size:0.75rem; padding:4px 10px; margin-left:12px; white-space:nowrap;" onclick="document.getElementById('conflictAlertBanner').classList.remove('show');">閉じる</button>
                </div>
            `;
        }

        switchTab('inputTab');
        const firstCell = document.querySelector('.conflict-highlight');
        if (firstCell) {
            firstCell.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        }
    }

    function clearConflictHighlights() {
        document.querySelectorAll('#inputTableBody .conflict-highlight').forEach(cell => {
            cell.classList.remove('conflict-highlight');
            cell.removeAttribute('data-conflict-reason');
            const val = cell.textContent.trim();
            cell.title = val ? `事前固定枠: ${val}（自動上書きロック中）` : 'クリックで記号入力';
        });
        const banner = document.getElementById('conflictAlertBanner');
        if (banner) {
            banner.classList.remove('show');
            banner.innerHTML = '';
        }
    }

    // ★ ST役職者の出勤状況を取得（POテーブルで役職者不在時にST役職者をカウント可能にする）
    function getSTChiefCoverageDays(floorKey, startDate) {
        const chiefDays = new Set();
        const subChiefDays = new Set();
        if (isST || !floorKey) return { chiefDays, subChiefDays };
        try {
            const rawSt = localStorage.getItem('shift_schedule_st_term_' + startDate);
            if (!rawSt) return { chiefDays, subChiefDays };
            const stData = JSON.parse(rawSt);
            if (!stData || !Array.isArray(stData.staffList)) return { chiefDays, subChiefDays };
            stData.staffList.forEach((st, sIdx) => {
                if (st.isUnused) return;
                const matchesFloor = (st.floor === floorKey || (st.floor && st.floor.includes(floorKey)));
                if (!matchesFloor) return;
                const days = (stData.outputGrid && stData.outputGrid[sIdx]) ? stData.outputGrid[sIdx] : (st.days || []);
                for (let d = 0; d < days.length; d++) {
                    const cell = days[d];
                    const sym = (cell && typeof cell === 'object') ? cell.symbol : (cell || '');
                    const isWorking = sym && sym !== '休' && sym !== '有' && sym !== '特' && !sym.startsWith('上') && !sym.startsWith('下');
                    if (isWorking) {
                        if (st.isSectionChief || st.isChief) chiefDays.add(d);
                        if (st.isSubChief) subChiefDays.add(d);
                    }
                }
            });
        } catch (e) {
            console.warn('ST役職者データ読み込みスキップ:', e);
        }
        return { chiefDays, subChiefDays };
    }

    function checkInputConstraints(showToastOnSuccess = false) {
        const term = getTermInfo();

        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
        const stCoverage = getSTChiefCoverageDays(currentFloor, curStartDate);
        const res = validateInitialState(staffList, {
            dates: term.dates,
            standardHolidays: parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0'),
            isST: isST,
            stChiefWorkingDays: stCoverage.chiefDays,
            stSubChiefWorkingDays: stCoverage.subChiefDays
        });

        if (res.errors && res.errors.length > 0) {
            applyConflictHighlights(res.conflictCells, res.errors);
            if (showToastOnSuccess) {
                showToast(`⚠️ 希望枠に${res.errors.length}件の制約矛盾があります。該当セルをブルー網掛けで表示しました。`);
            }
        } else {
            clearConflictHighlights();
            if (showToastOnSuccess) {
                showToast('🎉 事前希望枠に制約矛盾はありません。');
            }
        }
        return res;
    }

    // ==========================================
    // 出力シート用 確定勤務表エラー＆網掛け制御
    // ==========================================
    let currentOutputConflicts = [];

    function clearOutputConflictHighlights() {
        document.querySelectorAll(
            '#outputTableHead .conflict-highlight, #checkTableHead .conflict-highlight, ' +
            '#outputTableBody .conflict-highlight, #checkTableBody .conflict-highlight, ' +
            '#outputTableFoot .conflict-highlight, #checkTableFoot .conflict-highlight'
        ).forEach(cell => {
            cell.classList.remove('conflict-highlight');
            cell.removeAttribute('data-conflict-reason');
            if (cell.dataset.stat || cell.dataset.footerStat || (cell.title && cell.title.includes('⚠️'))) {
                cell.removeAttribute('title');
            }
        });
        ['outputConflictAlertBanner', 'checkConflictAlertBanner'].forEach(id => {
            const banner = document.getElementById(id);
            if (banner) {
                banner.classList.remove('show');
                banner.innerHTML = '';
            }
        });
        currentOutputConflicts = [];
    }

    function applyOutputConflictHighlights(conflictCells, errors = []) {
        // 既存の網掛けを解除
        clearOutputConflictHighlights();

        currentOutputConflicts = conflictCells || [];

        if (currentOutputConflicts.length > 0) {
            currentOutputConflicts.forEach(item => {
                if (item.footerStat) {
                    // ★ 上部固定集計行およびフッター集計セル（早番・遅番・E・8時など）のブルー網掛け
                    const footCells = document.querySelectorAll(
                        `#outputTableHead td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#checkTableHead td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#outputTableFoot td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#checkTableFoot td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"]`
                    );
                    footCells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        cell.setAttribute('data-conflict-reason', item.reason || '特殊勤務人数不整合');
                        cell.title = `⚠️ 【人数不整合】${item.reason || '必要人数と一致していません'}`;
                    });
                } else if (item.statType) {
                    // ★ スタッフ行右側の集計列セル（例: 公休日数カウントエラー）のブルー網掛け
                    const statCells = document.querySelectorAll(
                        `#outputTableBody td[data-s="${item.staffIndex}"][data-stat="${item.statType}"], ` +
                        `#checkTableBody td[data-s="${item.staffIndex}"][data-stat="${item.statType}"]`
                    );
                    statCells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        cell.setAttribute('data-conflict-reason', item.reason || '集計不整合');
                        cell.title = `⚠️ 【集計不整合】${item.reason || '集計値が基準と一致していません'}`;
                    });
                } else if (item.dayIndex !== undefined && item.staffIndex !== undefined) {
                    // 日付セルのブルー網掛け
                    const cells = document.querySelectorAll(
                        `#outputTableBody td[data-s="${item.staffIndex}"][data-d="${item.dayIndex}"], ` +
                        `#checkTableBody td[data-s="${item.staffIndex}"][data-d="${item.dayIndex}"]`
                    );
                    cells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        const newReason = item.reason || '制約が守られていません';
                        const prevReason = cell.getAttribute('data-conflict-reason') || '';
                        const mergedReason = prevReason
                            ? (prevReason.includes(newReason) ? prevReason : `${prevReason}\n${newReason}`)
                            : newReason;
                        cell.setAttribute('data-conflict-reason', mergedReason);
                        cell.title = mergedReason.split('\n').map(r => `⚠️ 【制約違反】${r}`).join('\n');
                    });
                }
            });
        }

        // ★ ユーザー指示 (ver.38.0): ページ上部の青いエラーボックスは撤去（青い網掛け＋ツールチップ＋チェックボタンのモーダル一覧で確認）
        ['outputConflictAlertBanner', 'checkConflictAlertBanner'].forEach(id => {
            const banner = document.getElementById(id);
            if (banner) {
                banner.classList.remove('show');
                banner.style.display = 'none';
                banner.innerHTML = '';
            }
        });
    }

    // ★ 自動配分されたリフの誤消去検知チェック（ユーザー要望: 自動配分リフを間違えて消した場合に検知）
    // ※ 前タームからの続きで既にリフ（上1等）を取得済みのため当タームで配分対象外となったスタッフは警告しない
    function checkMissingAutoAssignedRef(grid, staffList, res) {
        if (!grid || !Array.isArray(grid)) return;
        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;

        staffList.forEach((st, sIdx) => {
            if (st.isUnused) return;

            // 当タームの希望入力シート（staffList[sIdx].days）にリフが入っているか、または当タームで自動配分されたかを確認
            const hasRefInCurrentInput = Array.isArray(st.days) && st.days.some(sym =>
                SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)
            );
            const wasAutoAssignedInCurrentTerm = autoAssignedStaffIds && autoAssignedStaffIds.has(`${curStartDate}:${st.id}`);

            // 当タームで最初から配分されていないスタッフ（前タームで上1等を取得済みで当ターム対象外のスタッフ）はチェック対象外
            if (!hasRefInCurrentInput && !wasAutoAssignedInCurrentTerm) return;

            // 当該スタッフのリフ（上1〜5、下1〜3）日数を出力グリッドから走査
            let refCount = 0;
            for (let d = 0; d < NUM_DAYS; d++) {
                const cell = grid[sIdx] ? grid[sIdx][d] : null;
                const sym = (cell && cell.symbol) ? cell.symbol : cell;
                if (SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)) {
                    refCount++;
                }
            }

            if (refCount === 0) {
                const warnMsg = `【スタッフ No.${st.id} ${st.name}】リフレッシュ休暇が設定されていません（自動配分後に誤って消去された可能性があります）。`;
                res.errors.push(warnMsg);
                res.isValid = false;
                res.conflictCells.push({
                    staffIndex: sIdx,
                    statType: 'ref',
                    reason: 'リフレッシュ休暇が未設定（自動配分後の誤消去の可能性）'
                });
            }
        });
    }

    // ステージ2: 修正作業エリア用の制約チェック（※特殊勤務が入っていないことはエラーとしない）
    function checkWorkAreaConstraints(showModalOnError = true, showToastOnSuccess = false) {
        if (!lastSolveResult || !lastSolveResult.grid) {
            if (showToastOnSuccess) showToast('勤務表がまだ生成されていません');
            return null;
        }

        const term = getTermInfo();

        const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
        const res = validateScheduleGrid(lastSolveResult.grid, staffList, {
            dates: term.dates,
            standardHolidays: stdHolidayVal,
            isFinal: false, // ★ 特殊勤務なしはエラー外
            isST: isST,
            isSouth: isSouth,
            isLife: isLife,
            stStaffData: linkedStStaffData,
            linkedStStaffData: linkedStStaffData
        });

        // 自動配分リフの誤消去チェック
        checkMissingAutoAssignedRef(lastSolveResult.grid, staffList, res);

        if (!res.isValid) {
            applyOutputConflictHighlights(res.conflictCells, res.errors);
            if (showModalOnError) {
                showErrorModal(res.errors, {
                    title: '修正作業エリア: 制約の指摘・エラー検知',
                    subtitle: `勤務表に${res.errors.length}件の制約指摘があります（該当セルは青い網掛けで表示中）。`,
                    desc: '※この段階では特殊勤務が入っていないことはエラーになりません。内容をご確認の上修正してください。'
                });
            } else if (showToastOnSuccess) {
                showToast(`⚠️ ${res.errors.length}件の制約指摘があります（青い網掛け表示中）`);
            }
        } else {
            clearOutputConflictHighlights();
            const banner = document.getElementById('outputConflictAlertBanner');
            if (banner) {
                banner.classList.add('show');
                banner.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="font-size:1.4rem;">🎉</span>
                            <div>
                                <strong style="color:#065f46; font-size:0.95rem;">基本制約（連勤・週休・属性人数等）が100%遵守されています！</strong>
                                <div style="font-size:0.82rem; color:#047857; margin-top:2px;">
                                    修正が完了しましたら「✨ 特殊勤務を入れる」ボタンで完成へお進みください。
                                </div>
                            </div>
                        </div>
                        <button class="btn btn-outline" style="font-size:0.75rem; padding:4px 10px;" onclick="document.getElementById('outputConflictAlertBanner').classList.remove('show');">閉じる</button>
                    </div>
                `;
            }
            if (showToastOnSuccess) {
                showToast('🎉 基本制約が完璧に遵守されています！');
            }
        }
        return res;
    }

    // ステージ3: 最終チェック&完成用の制約チェック（※特殊勤務の配置過不足も厳格にチェック）
    function checkFinalConstraints(showModalOnError = true, showToastOnSuccess = false) {
        if (!lastSolveResult || !lastSolveResult.grid) {
            if (showToastOnSuccess) showToast('勤務表がまだ生成されていません');
            return null;
        }

        const term = getTermInfo();

        const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
        const res = validateScheduleGrid(lastSolveResult.grid, staffList, {
            dates: term.dates,
            standardHolidays: stdHolidayVal,
            isFinal: true, // ★ 特殊勤務の過不足も含めてチェック
            isST: isST,
            isSouth: isSouth,
            isLife: isLife,
            stStaffData: linkedStStaffData,
            linkedStStaffData: linkedStStaffData
        });

        // 自動配分リフの誤消去チェック
        checkMissingAutoAssignedRef(lastSolveResult.grid, staffList, res);

        if (!res.isValid) {
            applyOutputConflictHighlights(res.conflictCells, res.errors);
            if (showModalOnError) {
                const specialDesc = isSouth 
                    ? '日別の特殊勤務人数（早:南2に1名・南3に1名 / 遅:南2に1名・南3に1名 / E:南2に1名・南3に1名）' 
                    : (isST || isLife ? '' : '日別の特殊勤務人数（早3/遅1/E2/8時1）');
                showErrorModal(res.errors, {
                    title: '最終チェック&完成: 制約の指摘・エラー検知',
                    subtitle: `完成勤務表に${res.errors.length}件の制約指摘があります（該当セルは青い網掛けで表示中）。`,
                    desc: `連勤制限や週休2日${specialDesc ? `、${specialDesc}` : ''}をご確認の上、必要に応じて修正してください。`
                });
            } else if (showToastOnSuccess) {
                showToast(`⚠️ ${res.errors.length}件の制約指摘があります（青い網掛け表示中）`);
            }
        } else {
            clearOutputConflictHighlights();
            const banner = document.getElementById('checkConflictAlertBanner');
            if (banner) {
                banner.classList.add('show');
                banner.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <span style="font-size:1.4rem;">🎉</span>
                            <div>
                                <strong style="color:#065f46; font-size:0.95rem;">すべての制約（連勤・週休・属性・特殊勤務配置）が100%遵守されています！</strong>
                                <div style="font-size:0.82rem; color:#047857; margin-top:2px;">
                                    すべてのハード制約・ソフト制約が完全クリアされた完璧な勤務表です。
                                </div>
                            </div>
                        </div>
                        <button class="btn btn-outline" style="font-size:0.75rem; padding:4px 10px;" onclick="document.getElementById('checkConflictAlertBanner').classList.remove('show');">閉じる</button>
                    </div>
                `;
            }
            if (showToastOnSuccess) {
                showToast('🎉 すべての制約が完璧に遵守されています！');
            }
        }
        return res;
    }

    // 後方互換性エイリアス
    function checkOutputConstraints(showToastOnSuccess = false) {
        return checkFinalConstraints(false, showToastOnSuccess);
    }

    
    // ★ ユーザー指示: 記号パレットバグ修正＆リアルタイムアクティブ記号の取得
    function getActivePaletteSymbol(isOutput = false) {
        const activeTabPanel = document.querySelector('.tab-panel.active');
        if (activeTabPanel) {
            const btn = activeTabPanel.querySelector('.palette-btn.selected');
            if (btn && btn.dataset.sym !== undefined) return btn.dataset.sym;
        }
        const anyBtn = document.querySelector('.palette-btn.selected');
        if (anyBtn && anyBtn.dataset.sym !== undefined) return anyBtn.dataset.sym;
        return isOutput ? currentOutputSelectedSymbol : currentSelectedSymbol;
    }

    // ★ ユーザー指示: コピペモード用状態変数（デフォルトON）
    let isCopyMode = true;
    let clipboardSymbol = null;
    let selectedCopyCell = null;

    // ★ マスターテーブル共通フロア定義 & 展開状態永続保持用Set（再描画時も折りたたまれず展開状態を100%維持）
    const MASTER_FLOOR_CONFIGS = [
        { id: '1f', floorKey: '1F', label: '1階', bg: '#f0f8ff', headerBg: '#e0f2fe', border: '#bae6fd', badgeColor: '#0369a1' },
        { id: '2f', floorKey: '2F', label: '2階', bg: '#fff8f0', headerBg: '#ffedd5', border: '#fed7aa', badgeColor: '#c2410c' },
        { id: '3f', floorKey: '3F', label: '3階', bg: '#ecfdf5', headerBg: '#a7f3d0', border: '#34d399', badgeColor: '#065f46' },
        { id: 'south', floorKey: '南', label: '南', bg: '#faf5ff', headerBg: '#f3e8ff', border: '#e9d5ff', badgeColor: '#7e22ce' }
    ];
    const masterExpandedFloors = new Set();

    // ★ ユーザー指示: マスターテーブル直接セル更新・コピペ共通関数
    function updateMasterIntegrationCell(cell, newSym) {
        if (!cell) return false;
        const floorId = cell.dataset.floor;
        const isStCell = (cell.dataset.isSt === '1');
        const isHaCell = (cell.dataset.isHa === '1');
        const staffId = cell.dataset.staffId;
        const staffName = cell.dataset.staffName;
        const haIdx = parseInt(cell.dataset.haIdx, 10);
        const dayIdx = parseInt(cell.dataset.day, 10);

        const termSel = document.getElementById('masterTermSelect') || document.getElementById('termSelect');
        const curStartDate = (termSel && termSel.value) ? termSel.value : (document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01');
        const isLifeCell = (floorId === 'life') || isHaCell;
        const targetKey = isLifeCell
            ? `shift_schedule_life_term_${curStartDate}`
            : (isStCell ? `shift_schedule_st_term_${curStartDate}` : `shift_schedule_${floorId}_term_${curStartDate}`);

        try {
            let raw = localStorage.getItem(targetKey);
            let fData = null;
            if (raw) {
                try { fData = JSON.parse(raw); } catch (e) {}
            }
            if (!fData && isLifeCell) {
                let baseStaff = [];
                try {
                    const rawM = localStorage.getItem('shift_schedule_life_staff_master');
                    if (rawM) baseStaff = JSON.parse(rawM);
                } catch (e) {}
                if (!baseStaff || baseStaff.length === 0) {
                    baseStaff = [
                        { id: 41, name: '生活期 ハ1', haSection: 'ハ1', isUnused: false },
                        { id: 42, name: '生活期 ハ2', haSection: 'ハ2', isUnused: false },
                        { id: 43, name: '生活期 ハ3', haSection: 'ハ3', isUnused: false },
                        { id: 44, name: '生活期 ハ南', haSection: 'ハ南', isUnused: false }
                    ];
                }
                fData = {
                    staffList: baseStaff,
                    outputGrid: baseStaff.map(() => new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false })))
                };
                raw = JSON.stringify(fData);
            }
            if (!fData || !Array.isArray(fData.staffList)) return false;

            let stIdx = -1;
            if (isHaCell) {
                if (haIdx >= 0 && fData.staffList[haIdx]) {
                    stIdx = haIdx;
                } else {
                    stIdx = fData.staffList.findIndex(st => (staffId && String(st.id) === String(staffId)) || st.name === staffName || (st.haSection && staffName.includes(st.haSection)));
                }
                if (stIdx === -1) {
                    fData.staffList.push({ id: staffId || 41, name: staffName, isUnused: false });
                    stIdx = fData.staffList.length - 1;
                }
            } else {
                stIdx = fData.staffList.findIndex(st => (staffId && String(st.id) === String(staffId)) || st.name === staffName);
            }
            if (stIdx === -1) return false;

            if (!Array.isArray(fData.outputGrid)) {
                fData.outputGrid = fData.staffList.map(st => {
                    if (Array.isArray(st.days)) return st.days.map(sym => ({ symbol: sym || '', isFixed: false }));
                    return new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false }));
                });
            } else {
                // ★ 既存のoutputGridがある場合でも、空セルにstaffList.days（希望入力の○等）を安全補完マージ！
                fData.staffList.forEach((st, s) => {
                    if (!fData.outputGrid[s]) {
                        fData.outputGrid[s] = new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false }));
                    }
                    if (Array.isArray(st.days)) {
                        for (let d = 0; d < NUM_DAYS; d++) {
                            const c = fData.outputGrid[s][d];
                            const curSym = (c && typeof c === 'object') ? c.symbol : (c || '');
                            if (!curSym && st.days[d]) {
                                fData.outputGrid[s][d] = { symbol: st.days[d], isFixed: false };
                            }
                        }
                    }
                });
            }
            while (fData.outputGrid.length < fData.staffList.length) {
                fData.outputGrid.push(new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false })));
            }
            if (!Array.isArray(fData.outputGrid[stIdx])) {
                fData.outputGrid[stIdx] = new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false }));
            }
            while (fData.outputGrid[stIdx].length < NUM_DAYS) {
                fData.outputGrid[stIdx].push({ symbol: '', isFixed: false });
            }

            const curCell = fData.outputGrid[stIdx][dayIdx];
            const curFixed = (curCell && typeof curCell === 'object') ? !!curCell.isFixed : false;

            if (newSym === 'P') {
                const curSym = (curCell && typeof curCell === 'object') ? curCell.symbol : (curCell || '');
                fData.outputGrid[stIdx][dayIdx] = { symbol: curSym, isFixed: !curFixed };
            } else {
                fData.outputGrid[stIdx][dayIdx] = { symbol: newSym, isFixed: curFixed };
                // ★ 病棟テーブルの希望入力シート用 days も確実に更新！
                if (fData.staffList && fData.staffList[stIdx]) {
                    if (!Array.isArray(fData.staffList[stIdx].days)) {
                        fData.staffList[stIdx].days = new Array(NUM_DAYS).fill('');
                    }
                    while (fData.staffList[stIdx].days.length < NUM_DAYS) {
                        fData.staffList[stIdx].days.push('');
                    }
                    fData.staffList[stIdx].days[dayIdx] = newSym;
                }
            }

            const openFloors = Array.from(masterExpandedFloors);
            const prevJson = raw;
            fData.updatedAt = new Date().toISOString();
            const nextJson = JSON.stringify(fData);
            const saveDeptId = isLifeCell ? 'life' : (isStCell ? 'st' : floorId);
            if (typeof pushMasterHistory === 'function') {
                pushMasterHistory({
                    targetKey: targetKey,
                    saveDeptId: saveDeptId,
                    curStartDate: curStartDate,
                    prevJson: prevJson,
                    nextJson: nextJson,
                    openFloors: openFloors
                });
            }
            localStorage.setItem(targetKey, nextJson);

            // ★ ユーザー指示: マスターでの修正内容を該当病棟のサーバー保存ファイル（data/dept_*.json）にも即時書き戻し！
            try {
                fetch('/api/cloud_sync', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        deptId: saveDeptId,
                        lastActiveDate: curStartDate,
                        termDate: curStartDate,
                        termData: fData,
                        savedTerms: [curStartDate]
                    })
                }).catch(e => console.warn('マスター修正のサーバーファイル保存失敗:', e));
            } catch (err) {}

            // ★ マスター確定直前7日実績も即時更新
            if (typeof saveMasterConfirmedLast7Days === 'function') {
                saveMasterConfirmedLast7Days(curStartDate);
            }

            // 全体サマリー＆階別集計を即時再描画（masterExpandedFloorsにより展開行は折りたたまれず完全維持！）
            if (typeof renderMasterIntegrationView === 'function') {
                renderMasterIntegrationView();
            }

            // 貼り付け後もセルのフォーカス・選択枠を再付与
            const reSelected = document.querySelector(`.master-editable-cell[data-floor="${floorId}"][data-staff-id="${staffId}"][data-day="${dayIdx}"]`);
            if (reSelected) {
                if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
                reSelected.classList.add('copy-selected-cell');
                selectedCopyCell = reSelected;
            }

            showToast(`📋 【${newSym || '空欄'}】を${staffName}（${dayIdx + 1}日目）に反映しました`);
            return true;
        } catch (err) {
            console.error('マスター直接修正エラー:', err);
            return false;
        }
    }

    // ★ ユーザー指示: 特殊勤務（早・遅・E・8時）の目立つ背景色分けヘルパー（全画面・全テーブル共通）
    function applySpecialDutyCellClass(cell, sym) {
        if (!cell) return;
        cell.classList.remove('cell-special-early', 'cell-special-late', 'cell-special-eve', 'cell-special-h8');
        if (sym === '早' || sym === 'ハヤ') cell.classList.add('cell-special-early');
        else if (sym === '遅') cell.classList.add('cell-special-late');
        else if (sym === 'E') cell.classList.add('cell-special-eve');
        else if (sym === '8時') cell.classList.add('cell-special-h8');
        cell.dataset.sym = sym || '';
    }

    let currentOutputSelectedSymbol = '休';

    // 入力シート用パレット
    document.querySelectorAll('.palette-btn:not(.output-palette-btn):not(.check-palette-btn)').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.palette-btn:not(.output-palette-btn):not(.check-palette-btn)').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            currentSelectedSymbol = btn.dataset.sym;
        });
    });

    // 出力シート用パレット
    document.querySelectorAll('.output-palette-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.output-palette-btn').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            currentOutputSelectedSymbol = btn.dataset.sym;
        });
    });

    // チェックシート用パレット
    document.querySelectorAll('.check-palette-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.check-palette-btn').forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            currentOutputSelectedSymbol = btn.dataset.sym;
        });
    });

    // ★ 日別出勤加減ボタン（+ / -）のグローバルイベントリスナー
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.day-offset-btn');
        if (!btn) return;
        const d = parseInt(btn.dataset.d, 10);
        if (isNaN(d)) return;
        if (btn.classList.contains('offset-plus')) {
            setDayOffset(d, 0.5);
        } else if (btn.classList.contains('offset-minus')) {
            setDayOffset(d, -0.5);
        }
    });

    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabPanels = document.querySelectorAll('.tab-panel');

    function switchTab(tabId) {
        tabBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });
        tabPanels.forEach(panel => {
            const isActive = (panel.id === tabId);
            panel.classList.toggle('active', isActive);
            // ★ インラインスタイルが存在していても確実に強制表示/非表示を同期切り替え！
            panel.style.display = isActive ? 'block' : 'none';
        });
        if (tabId === 'offsetTab' && typeof renderOffsetTab === 'function') {
            renderOffsetTab();
        }
        if (isMaster && (tabId === 'checkTab' || tabId === 'statsTab')) {
            renderMasterIntegrationView();
        }
        if (tabId === 'statsTab' && typeof renderCustomStatsDashboard === 'function') {
            renderCustomStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
        }
        if (isLife && tabId === 'checkTab') {
            // 生活期は基本勤務表がそのまま完成版のため、checkTableに自動同期描画！
            if (lastSolveResult && lastSolveResult.grid) {
                renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
            }
        }
        saveCurrentTermToStorage(); // ★ アクティブタブ状態も自動保存
    }

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            switchTab(btn.dataset.tab);
        });
    });

    // ==========================================
    // ★ 日本の祝日判定ロジック（国民の祝日・振替休日・国民の休日）
    // ==========================================
    function isJapaneseHoliday(year, month, day) {
        // month: 1〜12, day: 1〜31
        const fixedHolidays = {
            '1-1': '元日',
            '2-11': '建国記念の日',
            '2-23': '天皇誕生日',
            '4-29': '昭和の日',
            '5-3': '憲法記念日',
            '5-4': 'みどりの日',
            '5-5': 'こどもの日',
            '8-11': '山の日',
            '11-3': '文化の日',
            '11-23': '勤労感謝の日'
        };

        const calcVernalEquinox = (y) => Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
        const calcAutumnEquinox = (y) => Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));

        const vernalDay = calcVernalEquinox(year);
        const autumnDay = calcAutumnEquinox(year);

        const getNthMonday = (y, m, n) => {
            const firstDay = new Date(y, m - 1, 1).getDay(); // 0=日, 1=月
            const firstMonday = (1 - firstDay + 7) % 7 + 1;
            return firstMonday + (n - 1) * 7;
        };

        const adultDay = getNthMonday(year, 1, 2);      // 1月第2月曜: 成人の日
        const oceanDay = getNthMonday(year, 7, 3);      // 7月第3月曜: 海の日
        const eldersDay = getNthMonday(year, 9, 3);     // 9月第3月曜: 敬老の日
        const sportsDay = getNthMonday(year, 10, 2);    // 10月第2月曜: スポーツの日

        const isBaseHoliday = (y, m, d) => {
            const key = `${m}-${d}`;
            if (fixedHolidays[key]) return true;
            if (m === 3 && d === vernalDay) return true;
            if (m === 9 && d === autumnDay) return true;
            if (m === 1 && d === adultDay) return true;
            if (m === 7 && d === oceanDay) return true;
            if (m === 9 && d === eldersDay) return true;
            if (m === 10 && d === sportsDay) return true;
            return false;
        };

        if (isBaseHoliday(year, month, day)) return true;

        // 振替休日判定（日曜日に重なった祝日の翌日以降の最初の平日）
        const checkDate = new Date(year, month - 1, day);
        if (checkDate.getDay() !== 0) {
            let cur = new Date(checkDate);
            while (true) {
                cur.setDate(cur.getDate() - 1);
                const curY = cur.getFullYear();
                const curM = cur.getMonth() + 1;
                const curD = cur.getDate();
                if (isBaseHoliday(curY, curM, curD)) {
                    if (cur.getDay() === 0) {
                        return true; // 日曜日の祝日に対する振替休日
                    }
                } else {
                    break;
                }
            }
        }

        // 国民の休日判定（祝日と祝日に挟まれた平日）
        const prevDate = new Date(year, month - 1, day - 1);
        const nextDate = new Date(year, month - 1, day + 1);
        if (isBaseHoliday(prevDate.getFullYear(), prevDate.getMonth() + 1, prevDate.getDate()) &&
            isBaseHoliday(nextDate.getFullYear(), nextDate.getMonth() + 1, nextDate.getDate())) {
            return true;
        }

        return false;
    }

    // ★ ターム期間・タイトル情報の取得（※/※※～※/※※勤務表）
    function getTermInfo(explicitStartDate) {
        const input = document.getElementById('termStartDate');
        const startStr = explicitStartDate || (input && input.value ? input.value : (currentWorkingStartDate || '2026-04-01'));
        const termDef = findTermByStartDate(startStr);
        const activeNumDays = (termDef && termDef.numDays) ? termDef.numDays : 28;
        NUM_DAYS = activeNumDays;

        // staffList の days 配列長を NUM_DAYS に安全同期
        if (Array.isArray(staffList)) {
            staffList.forEach(s => {
                if (Array.isArray(s.days)) {
                    while (s.days.length < NUM_DAYS) s.days.push('');
                }
            });
        }

        const parts = startStr.split('-').map(Number);
        const startDate = new Date(parts[0], parts[1] - 1, parts[2]);

        const dates = [];
        for (let i = 0; i < NUM_DAYS; i++) {
            const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
            const y = d.getFullYear();
            const m = d.getMonth() + 1;
            const day = d.getDate();
            const wIdx = (d.getDay() + 6) % 7; // 月曜=0, 日曜=6
            const isHoliday = isJapaneseHoliday(y, m, day);
            dates.push({
                y,
                m,
                year: y,
                month: m,
                day,
                weekday: WEEKDAYS[wIdx],
                label: `${m}/${day}`,
                wIdx,
                isSun: (wIdx === 6),
                isSat: (wIdx === 5),
                isHoliday,
                isHol: isHoliday,
                dateObj: d
            });
        }
        const first = dates[0];
        const last = dates[dates.length - 1];
        const title = `${first.m}/${first.day}～${last.m}/${last.day}勤務表`;
        const badgeText = termDef
            ? `第${termDef.termNo}ターム (${first.m}/${first.day}～${last.m}/${last.day})`
            : title;

        // UI表示の更新
        const termSelect = document.getElementById('termSelect');
        if (termSelect && termDef && termSelect.value !== termDef.startDate) {
            termSelect.value = termDef.startDate;
        }
        const endDisplay = document.getElementById('termEndDateDisplay');
        if (endDisplay) {
            const lastY = last.dateObj.getFullYear();
            const lastM = String(last.m).padStart(2, '0');
            const lastD = String(last.day).padStart(2, '0');
            endDisplay.textContent = `${lastY}-${lastM}-${lastD}`;
        }
        const badge = document.getElementById('termTitleBadge');
        if (badge) badge.textContent = badgeText;
        const daysBadge = document.getElementById('termDaysBadge');
        if (daysBadge) daysBadge.textContent = `${NUM_DAYS}日間`;

        const outTitle = document.getElementById('outputTitleDisplay');
        if (outTitle) outTitle.textContent = `✏️ ${title}（修正作業エリア）`;
        const isMasterView = isMaster || !!document.getElementById('masterTermSelect');
        const checkTitle = document.getElementById('checkTitleDisplay');
        if (checkTitle) {
            if (isMasterView) {
                checkTitle.textContent = `🏢 ${title}（全フロア統合サマリー＆勤務詳細集約）`;
            } else {
                checkTitle.textContent = `🔍 ${title}（最終チェック&完成）`;
            }
        }

        if (typeof updateRefreshBadge === 'function') {
            updateRefreshBadge(dates);
        }

        return {
            title,
            badgeText,
            dates,
            first,
            last,
            numDays: NUM_DAYS,
            isTerm13: !!(termDef && termDef.isTerm13)
        };
    }

    const termStartDateInput = document.getElementById('termStartDate');
    if (termStartDateInput) {
        termStartDateInput.addEventListener('change', () => {
            const newDate = termStartDateInput.value;
            if (!newDate || newDate === currentWorkingStartDate) return;

            // 1. 直前の期間データをその日付キーで安全に保存！
            saveCurrentTermToStorage(currentWorkingStartDate);

            // 2. 新しい期間の保存データが存在するかチェック
            const key = `${STORAGE_KEY_PREFIX}${newDate}`;
            if (localStorage.getItem(key)) {
                currentWorkingStartDate = newDate;
                loadTermFromStorage(newDate);
                showToast(`💾 保存済みデータ（${newDate}～）を復元しました`);
            } else {
                currentWorkingStartDate = newDate;
                initNewTerm(newDate);
                showToast(`🆕 新規期間（${newDate}～）を開始しました（クラウド自動保存中）`);
            }
            renderSavedTermsSelect();
        });
    }

    const savedTermsSelect = document.getElementById('savedTermsSelect');
    if (savedTermsSelect) {
        savedTermsSelect.addEventListener('change', () => {
            const selectedDate = savedTermsSelect.value;
            if (!selectedDate) return;

            // 別の期間に切り替える場合のみ、直前の期間データを自動保存
            if (selectedDate !== currentWorkingStartDate) {
                saveCurrentTermToStorage();
            }

            currentWorkingStartDate = selectedDate;
            const loaded = loadTermFromStorage(selectedDate);
            if (loaded) {
                showToast(`💾 保存済み期間（${selectedDate}～）を呼び出しました`);
            } else {
                initNewTerm(selectedDate);
                showToast(`🆕 期間（${selectedDate}～）を開きました`);
            }

            // 呼出後は選択肢を「(保存済み期間の呼出)」にリセット（次回も同じ期間を選択可能にする）
            renderSavedTermsSelect();
        });
    }

    const resetCurrentTermBtn = document.getElementById('resetCurrentTermBtn');
    if (resetCurrentTermBtn) {
        resetCurrentTermBtn.addEventListener('click', () => {
            const term = getTermInfo();

            if (confirm(`【${term.title}】の作業内容（希望入力・作成済み勤務表）を初期状態（白紙）に戻しますか？`)) {
                initNewTerm(currentWorkingStartDate);
                pushStateToCloud(false);
                showToast(`🗑️ 【${term.title}】を白紙に戻しました`);
            }
        });
    }

    const standardHolidaySelect = document.getElementById('standardHolidaySelect');
    if (standardHolidaySelect) {
        standardHolidaySelect.addEventListener('change', () => {
            saveCurrentTermToStorage();
        });
    }

    // 前ターム実績を自動取込ボタン（直前の保存済み勤務表の最終7日間実績を反映）
    const syncPrevTermHistoryBtn = document.getElementById('syncPrevTermHistoryBtn');
    if (syncPrevTermHistoryBtn) {
        syncPrevTermHistoryBtn.addEventListener('click', () => {
            const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
            const prevTerm = findPreviousTerm(curDate);
            if (!prevTerm) {
                let prevLabel = '直前ターム';
                if (Array.isArray(GLOBAL_TERMS)) {
                    const idx = GLOBAL_TERMS.findIndex(t => t.startDate === curDate);
                    if (idx > 0) prevLabel = GLOBAL_TERMS[idx - 1].label;
                }
                alert(`直前の勤務表【${prevLabel}】の保存データが見つからないため、前ターム最終7日間実績は空白のままにします。`);
                return;
            }
            const pTermDef = (typeof findTermByStartDate === 'function') ? findTermByStartDate(prevTerm) : null;
            const pD = new Date(prevTerm + 'T00:00:00');
            const pEndD = new Date(pD);
            pEndD.setDate(pEndD.getDate() + ((pTermDef && pTermDef.numDays ? pTermDef.numDays : 28) - 1));
            const pTitle = `${pD.getMonth() + 1}/${pD.getDate()}～${pEndD.getMonth() + 1}/${pEndD.getDate()}`;

            if (confirm(`直前の勤務表【${pTitle}】の最終7日間の勤務実績を、この期間の「前ターム最終7日間実績」に取り込みますか？\n（※現在入力されている前実績は上書きされます）`)) {
                pushHistory();
                applyPreviousTermHistory(prevTerm, true);
            }
        });
    }

    // ==========================================
    // ★ リフレッシュ休暇（リフ）自動配分・管理システム
    // ==========================================
    function updateRefreshBadge(dates) {
        const badge = document.getElementById('refreshTermBadge');
        if (!badge) return;
        const curDates = dates || getTermInfo().dates;
        const groups = (typeof getTermRefreshGroups === 'function') ? getTermRefreshGroups(curDates) : [];
        if (groups && groups.length > 0) {
            const grpTexts = groups.map(g => `${g.month}月分(${g.symbol}: ${g.dayIndices.length}日間)`).join(' + ');
            badge.innerHTML = `🌴 リフ対象: ${grpTexts}`;
            badge.style.display = 'inline-block';
            badge.title = `この期間にはリフレッシュ休暇（${groups.map(g => g.symbol).join(', ')}）の対象日が含まれています`;
        } else {
            badge.style.display = 'none';
        }
    }

    function getObtainedRefreshHistory(currentStartDate) {
        const pastHistory = {};
        const currentHistory = {};
        const futureHistory = {};
        const allHistoryDetails = [];

        // ★ ver.42.0: 氏名正規化（全角/半角スペース・制御文字をすべて除去）＆リフ記号正規化（全角数字→半角数字）
        const normalizeNameKey = (n) => cleanTextValue(String(n || '')).replace(/[\s\u3000]+/g, '');
        const normalizeRefKey = (sym) => String(sym || '').trim().replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));

        for (let i = 1; i <= NUM_STAFF; i++) {
            pastHistory[i] = new Set();
            currentHistory[i] = new Set();
            futureHistory[i] = new Set();
        }

        // 現在のスタッフ一覧から、正規化氏名・旧姓・IDによる逆引きマップを構築
        const nameToCurrentId = new Map();
        const validCurrentIds = new Set();
        staffList.forEach((st, sIdx) => {
            const cId = st.id || (sIdx + 1);
            validCurrentIds.add(cId);
            if (!pastHistory[cId]) pastHistory[cId] = new Set();
            if (!currentHistory[cId]) currentHistory[cId] = new Set();
            if (!futureHistory[cId]) futureHistory[cId] = new Set();
            const nKey = normalizeNameKey(st.name);
            const pKey = normalizeNameKey(st.prevName);
            if (nKey) nameToCurrentId.set(nKey, cId);
            if (pKey) nameToCurrentId.set(pKey, cId);
        });

        const resolveStaffId = (savedSt, sIdx, isSameDept) => {
            const nKey = savedSt ? normalizeNameKey(savedSt.name) : '';
            const pKey = savedSt ? normalizeNameKey(savedSt.prevName) : '';
            if (nKey && nameToCurrentId.has(nKey)) return nameToCurrentId.get(nKey);
            if (pKey && nameToCurrentId.has(pKey)) return nameToCurrentId.get(pKey);
            // 同一病棟の過去/他タームで名前表記変更があった場合も ID 一致で漏れなく照合
            if (isSameDept && savedSt && savedSt.id !== undefined && validCurrentIds.has(savedSt.id)) {
                return savedSt.id;
            }
            return null;
        };

        try {
            // ★ ユーザー指示: 病棟異動者（例: 6月まで1階、7月から2階）の過去データを全館・全ターム横断で集約カウント！
            const allDeptPrefixes = [
                'shift_schedule_1f_term_',
                'shift_schedule_2f_term_',
                'shift_schedule_3f_term_',
                'shift_schedule_south_term_',
                'shift_schedule_st_term_',
                'shift_schedule_life_term_',
                'shift_schedule_master_term_',
                'shift_schedule_term_' // 旧バージョン互換
            ];

            // 自病棟の保存済みタームだけでなく、全病棟の全保存タームキーを網羅収集！
            const allTermDateSet = new Set(getSavedTerms());
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k) continue;
                for (const pfx of allDeptPrefixes) {
                    if (k.startsWith(pfx)) {
                        const dPart = k.slice(pfx.length);
                        if (/^\d{4}-\d{2}-\d{2}$/.test(dPart) && dPart >= '2026-04-01') {
                            allTermDateSet.add(dPart);
                        }
                        break;
                    }
                }
            }
            const terms = Array.from(allTermDateSet).sort();

            const checkedKeys = new Set();
            allDeptPrefixes.forEach(prefix => {
                terms.forEach(termDate => {
                    const key = `${prefix}${termDate}`;
                    if (checkedKeys.has(key)) return;
                    checkedKeys.add(key);

                    // 当タームかつ現在病棟分は現在メモリ上のデータを最優先するためスキップ
                    if (prefix === STORAGE_KEY_PREFIX && termDate === currentStartDate) return;

                    const isPast = (termDate < currentStartDate);
                    const raw = localStorage.getItem(key);
                    if (!raw) return;

                    let data = null;
                    try { data = JSON.parse(raw); } catch (e) { return; }
                    if (!data) return;

                    const isSameDept = (prefix === STORAGE_KEY_PREFIX);
                    if (data.outputGrid && Array.isArray(data.outputGrid)) {
                        data.outputGrid.forEach((row, sIdx) => {
                            const savedSt = (data.staffList && data.staffList[sIdx]);
                            const staffId = resolveStaffId(savedSt, sIdx, isSameDept);

                            if (!staffId) return; // 現在の病棟にいないスタッフはスキップ

                            if (!pastHistory[staffId]) pastHistory[staffId] = new Set();
                            if (!futureHistory[staffId]) futureHistory[staffId] = new Set();

                            row.forEach((cell, dIdx) => {
                                const rawSym = (cell && cell.symbol) ? cell.symbol : cell;
                                const sym = normalizeRefKey(rawSym);
                                if (SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)) {
                                    if (isPast) {
                                        pastHistory[staffId].add(sym);
                                    } else {
                                        futureHistory[staffId].add(sym);
                                    }
                                    allHistoryDetails.push({
                                        staffId,
                                        staffName: savedSt ? savedSt.name : `スタッフ ${staffId}`,
                                        termDate,
                                        symbol: sym,
                                        dayIndex: dIdx,
                                        isCurrent: false
                                    });
                                }
                            });
                        });
                    } else if (data.staffList && Array.isArray(data.staffList)) {
                        data.staffList.forEach((st, sIdx) => {
                            const staffId = resolveStaffId(st, sIdx, isSameDept);

                            if (!staffId) return;

                            if (!pastHistory[staffId]) pastHistory[staffId] = new Set();
                            if (!futureHistory[staffId]) futureHistory[staffId] = new Set();

                            if (Array.isArray(st.days)) {
                                st.days.forEach((rawSym, dIdx) => {
                                    const sym = normalizeRefKey(rawSym);
                                    if (SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)) {
                                        if (isPast) {
                                            pastHistory[staffId].add(sym);
                                        } else {
                                            futureHistory[staffId].add(sym);
                                        }
                                        allHistoryDetails.push({
                                            staffId,
                                            staffName: st.name || `スタッフ ${staffId}`,
                                            termDate,
                                            symbol: sym,
                                            dayIndex: dIdx,
                                            isCurrent: false
                                        });
                                    }
                                });
                            }
                        });
                    }
                });
            });
        } catch (e) {
            console.error('リフ取得履歴のスキャン中にエラー:', e);
        }

        // 現在メモリ上の staffList.days（および確定グリッドがある場合は lastSolveResult.grid）にあるリフを当ターム取得として追加
        staffList.forEach((st, sIdx) => {
            if (st.isUnused) return;
            const staffId = st.id || (sIdx + 1);
            if (!currentHistory[staffId]) currentHistory[staffId] = new Set();
            if (Array.isArray(st.days)) {
                st.days.forEach((sym, dIdx) => {
                    if (SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)) {
                        currentHistory[staffId].add(sym);
                        allHistoryDetails.push({
                            staffId,
                            staffName: st.name,
                            termDate: currentStartDate,
                            symbol: sym,
                            dayIndex: dIdx,
                            isCurrent: true
                        });
                    }
                });
            }
            if (lastSolveResult && Array.isArray(lastSolveResult.grid) && Array.isArray(lastSolveResult.grid[sIdx])) {
                lastSolveResult.grid[sIdx].forEach((cell, dIdx) => {
                    const sym = (cell && cell.symbol) ? cell.symbol : cell;
                    if (SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym)) {
                        currentHistory[staffId].add(sym);
                    }
                });
            }
        });

        return { pastHistory, currentHistory, futureHistory, allHistoryDetails };
    }

    function handleAutoAssignRefreshHolidays(options = {}) {
        const silent = !!options.silent;
        const term = getTermInfo();

        const groups = (typeof getTermRefreshGroups === 'function') ? getTermRefreshGroups(term.dates) : [];

        if (!groups || groups.length === 0) {
            if (!silent) {
                showToast('ℹ️ 現在の期間（' + term.title + '）はリフレッシュ休暇の対象月ではありません（対象: 6〜10月, 12〜2月）');
            }
            return { success: false, assignedCount: 0, reason: 'not_refresh_month' };
        }

        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
        const { pastHistory, futureHistory } = getObtainedRefreshHistory(curStartDate);

        pushHistory();
        const res = autoAssignRefreshHolidaysCore(staffList, term.dates, {
            obtainedHistory: pastHistory,
            futureHistory: futureHistory
        });

        if (res.assignedCount > 0) {
            // ★ 自動配分されたリフのセルおよび対象スタッフを当ターム日付付きで記録（通常文字・編集自由扱い＆誤消去検知用）
            if (Array.isArray(res.assignments)) {
                res.assignments.forEach(a => {
                    autoAssignedRefKeys.add(`${curStartDate}:${a.staffIndex},${a.dayIndex}`);
                    autoAssignedStaffIds.add(`${curStartDate}:${a.staffId}`);
                });
            }
            renderInputTable();
            saveCurrentTermToStorage();
            playNotificationSound();

            if (!silent) {
                const modal = document.getElementById('refreshResultModal');
                const detailsEl = document.getElementById('refreshResultDetails');
                const subtitleEl = document.getElementById('refreshResultSubtitle');

                if (subtitleEl) {
                    subtitleEl.textContent = `🌴 リフレッシュ休暇を計 ${res.assignedCount} 名に自動配分しました（重複なし・前ターム照合済）`;
                }

                if (detailsEl) {
                    let html = '<div style="display:flex; flex-direction:column; gap:8px;">';
                    res.groupResults.forEach(grp => {
                        html += `
                            <div style="border-left: 3px solid #10b981; padding-left: 8px;">
                                <strong>【${grp.symbol} (${grp.month}月分)】</strong>: 
                                ターム内 ${grp.daysInTerm}日 / 月全${grp.totalMonthDays}日 ➔ 日割り目標: <strong>${grp.targetCount}名</strong><br>
                                <span style="font-size:0.8rem; color:#475569;">
                                    （既存希望: ${grp.alreadyInTerm}名 ＋ 今回自動配分: <strong style="color:#047857;">${grp.assignedNow}名</strong>）
                                </span>
                            </div>
                        `;
                    });
                    html += '</div>';

                    if (res.assignments.length > 0) {
                        html += '<div style="margin-top:10px; max-height:140px; overflow-y:auto; border-top:1px dashed #cbd5e1; padding-top:6px; font-size:0.78rem; color:#334155;">';
                        html += '<strong>配分詳細:</strong><br>';
                        res.assignments.forEach(a => {
                            html += `・No.${a.staffId} ${a.staffName} ➔ <strong>${a.dateStr}</strong> に【${a.symbol}】<br>`;
                        });
                        html += '</div>';
                    }

                    detailsEl.innerHTML = html;
                }

                if (modal) modal.classList.add('active', 'open');
                showToast(`🌴 リフレッシュ休暇を ${res.assignedCount} 名に日割り均等配分しました`);
            }
        } else {
            if (!silent) {
                showToast('ℹ️ リフレッシュ休暇は既に必要人数分が割り当て済みです（または全員取得済みです）');
            }
        }

        return res;
    }

    function openRefreshStatusModal() {
        const modal = document.getElementById('refreshStatusModal');
        const container = document.getElementById('refreshStatusTableContainer');
        const summaryText = document.getElementById('refStatusSummaryText');
        if (!modal || !container) return;

        const refSymbols = ['上1', '上2', '上3', '上4', '上5', '下1', '下2', '下3'];

        // ★ ver.39.1: マスターテーブルでは全6テーブル（1階〜南・ST・生活期）のスタッフ＆リフ消化実績を集約一覧表示
        if (isMaster) {
            const curStartDate = document.getElementById('masterTermSelect')?.value || currentWorkingStartDate || '2026-04-01';
            const depts = [
                { id: '1f', label: '1階' },
                { id: '2f', label: '2階' },
                { id: '3f', label: '3階' },
                { id: 'south', label: '南' },
                { id: 'st', label: 'ST' },
                { id: 'life', label: '生活期' }
            ];
            let html = `<table class="sheet-table" style="width:100%; font-size:0.8rem; border-collapse:collapse;">
                <thead><tr style="background:#f1f5f9;">
                    <th style="padding:6px; border:1px solid #cbd5e1; width:56px;">部署</th>
                    <th style="padding:6px; border:1px solid #cbd5e1; min-width:100px;">氏名</th>`;
            refSymbols.forEach(sym => {
                const bg = sym.startsWith('上') ? '#ecfdf5' : '#f0f9ff';
                const color = sym.startsWith('上') ? '#047857' : '#0369a1';
                html += `<th style="padding:6px; border:1px solid #cbd5e1; background:${bg}; color:${color}; text-align:center; width:54px;">${sym}</th>`;
            });
            html += `<th style="padding:6px; border:1px solid #cbd5e1; width:64px; text-align:center;">消化数</th></tr></thead><tbody>`;

            let totalStaffAll = 0;
            let totalObtainedAll = 0;
            depts.forEach(dp => {
                const prefix = `shift_schedule_${dp.id}_term_`;
                const staffMap = new Map();
                const curMap = new Map();
                const otherMap = new Map();

                // マスタ読み込み
                try {
                    const mRaw = localStorage.getItem(`shift_schedule_${dp.id}_staff_master`);
                    if (mRaw) {
                        const arr = JSON.parse(mRaw);
                        if (Array.isArray(arr)) {
                            arr.forEach(s => { if (s && !s.isUnused && !s.isLongLeave) staffMap.set(s.id, s); });
                        }
                    }
                } catch (e) {}

                // 全保存タームからリフ消化を集計
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (!k || !k.startsWith(prefix)) continue;
                    const tDate = k.slice(prefix.length);
                    try {
                        const dObj = JSON.parse(localStorage.getItem(k));
                        const stf = dObj.staffList || [];
                        const grd = dObj.outputGrid || null;
                        stf.forEach((s, idx) => {
                            if (!s || s.isUnused || s.isLongLeave) return;
                            if (!staffMap.has(s.id)) staffMap.set(s.id, s);
                            const targetSet = (tDate === curStartDate)
                                ? (curMap.get(s.id) || (curMap.set(s.id, new Set()), curMap.get(s.id)))
                                : (otherMap.get(s.id) || (otherMap.set(s.id, new Set()), otherMap.get(s.id)));
                            const row = (grd && grd[idx]) ? grd[idx] : null;
                            if (row) {
                                row.forEach(c => {
                                    const sym = (c && typeof c === 'object') ? (c.symbol || '') : String(c || '');
                                    if (refSymbols.includes(sym)) targetSet.add(sym);
                                });
                            } else if (Array.isArray(s.wishes)) {
                                s.wishes.forEach(w => { if (refSymbols.includes(w)) targetSet.add(w); });
                            }
                        });
                    } catch (e) {}
                }

                staffMap.forEach(st => {
                    totalStaffAll++;
                    const curS = curMap.get(st.id) || new Set();
                    const othS = otherMap.get(st.id) || new Set();
                    let cnt = 0;
                    html += `<tr><td style="padding:4px; border:1px solid #e2e8f0; text-align:center; font-weight:700; background:#f8fafc;">${dp.label}</td>
                        <td style="padding:4px 6px; border:1px solid #e2e8f0; font-weight:700;">${escapeHtmlText(st.name || '')}</td>`;
                    refSymbols.forEach(sym => {
                        if (curS.has(sym)) {
                            cnt++;
                            html += `<td style="padding:4px; border:1px solid #e2e8f0; text-align:center; background:#dcfce7; color:#166534; font-weight:800;">●当期</td>`;
                        } else if (othS.has(sym)) {
                            cnt++;
                            html += `<td style="padding:4px; border:1px solid #e2e8f0; text-align:center; background:#eff6ff; color:#1d4ed8; font-weight:700;">済</td>`;
                        } else {
                            html += `<td style="padding:4px; border:1px solid #e2e8f0; text-align:center; color:#cbd5e1;">-</td>`;
                        }
                    });
                    totalObtainedAll += cnt;
                    html += `<td style="padding:4px; border:1px solid #e2e8f0; text-align:center; font-weight:800;">${cnt}</td></tr>`;
                });
            });
            html += `</tbody></table>`;
            container.innerHTML = html;
            if (summaryText) {
                summaryText.textContent = `全6部署 有効スタッフ: ${totalStaffAll}名 ／ 全体リフ消化総数: ${totalObtainedAll}回`;
            }
            modal.classList.add('active', 'open');
            return;
        }

        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
        const { pastHistory, currentHistory, futureHistory } = getObtainedRefreshHistory(curStartDate);

        const activeStaff = staffList.filter(s => !s.isUnused && !s.isLongLeave);

        let html = `
            <table class="sheet-table" style="width: 100%; font-size: 0.8rem; border-collapse: collapse;">
                <thead>
                    <tr style="background: #f1f5f9;">
                        <th style="padding: 6px; border: 1px solid #cbd5e1; width: 45px;">No.</th>
                        <th style="padding: 6px; border: 1px solid #cbd5e1; min-width: 100px;">氏名</th>
        `;
        refSymbols.forEach(sym => {
            const isSummer = sym.startsWith('上');
            const bg = isSummer ? '#ecfdf5' : '#f0f9ff';
            const color = isSummer ? '#047857' : '#0369a1';
            html += `<th style="padding: 6px; border: 1px solid #cbd5e1; background: ${bg}; color: ${color}; text-align: center; width: 65px;">${sym}</th>`;
        });
        html += `
                        <th style="padding: 6px; border: 1px solid #cbd5e1; width: 75px; text-align: center;">消化数</th>
                    </tr>
                </thead>
                <tbody>
        `;

        let totalObtainedAll = 0;

        activeStaff.forEach(st => {
            const sId = st.id;
            const past = pastHistory[sId] || new Set();
            const cur = currentHistory[sId] || new Set();
            const fut = (futureHistory && futureHistory[sId]) ? futureHistory[sId] : new Set();
            let staffCount = 0;

            html += `<tr>`;
            html += `<td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: center; font-weight: 600;">${sId}</td>`;
            html += `<td style="padding: 4px 6px; border: 1px solid #e2e8f0; font-weight: 700; color: #1e293b;">${st.name}</td>`;

            refSymbols.forEach(sym => {
                if (cur.has(sym)) {
                    staffCount++;
                    totalObtainedAll++;
                    html += `<td style="padding: 4px; border: 1px solid #e2e8f0; text-align: center; background: #dcfce7; color: #15803d; font-weight: 800;" title="当タームで取得">🌴 当ターム</td>`;
                } else if (past.has(sym) || fut.has(sym)) {
                    staffCount++;
                    totalObtainedAll++;
                    html += `<td style="padding: 4px; border: 1px solid #e2e8f0; text-align: center; background: #e0f2fe; color: #0369a1; font-weight: 700;" title="他タームで取得済">✅ 済</td>`;
                } else {
                    html += `<td style="padding: 4px; border: 1px solid #e2e8f0; text-align: center; color: #94a3b8;">-</td>`;
                }
            });

            html += `<td style="padding: 4px 6px; border: 1px solid #e2e8f0; text-align: center; font-weight: 700; background: #f8fafc;">${staffCount} / 8</td>`;
            html += `</tr>`;
        });

        html += `</tbody></table>`;
        container.innerHTML = html;

        if (summaryText) {
            summaryText.textContent = `有効スタッフ: ${activeStaff.length}名 ／ 全体リフ消化総数: ${totalObtainedAll}回`;
        }

        modal.classList.add('active', 'open');
    }

    // イベントリスナーの登録
    const autoAssignRefBtn = document.getElementById('autoAssignRefBtn');
    if (autoAssignRefBtn) {
        autoAssignRefBtn.addEventListener('click', () => {
            handleAutoAssignRefreshHolidays({ silent: false });
        });
    }

    // ★ ver.39.0: 全タブ（①補正設定〜⑤集計データ・マスター含む）の「📊 リフ消化一覧」ボタンへイベント一括バインド
    document.querySelectorAll('.js-view-ref-status-btn, #viewRefStatusBtn').forEach(btn => {
        if (!btn.dataset.refBound) {
            btn.dataset.refBound = '1';
            btn.addEventListener('click', openRefreshStatusModal);
        }
    });

    const closeRefreshResultModalBtn = document.getElementById('closeRefreshResultModalBtn');
    if (closeRefreshResultModalBtn) {
        closeRefreshResultModalBtn.addEventListener('click', () => {
            document.getElementById('refreshResultModal')?.classList.remove('active', 'open');
        });
    }

    const refreshResultSolveBtn = document.getElementById('refreshResultSolveBtn');
    if (refreshResultSolveBtn) {
        refreshResultSolveBtn.addEventListener('click', () => {
            document.getElementById('refreshResultModal')?.classList.remove('active', 'open');
            const targetSolveBtn = document.getElementById('solveBtn') || document.getElementById('inputSolveBtn');
            if (targetSolveBtn) targetSolveBtn.click();
        });
    }

    const closeRefStatusModalBtn = document.getElementById('closeRefStatusModalBtn');
    if (closeRefStatusModalBtn) {
        closeRefStatusModalBtn.addEventListener('click', () => {
            document.getElementById('refreshStatusModal')?.classList.remove('active', 'open');
        });
    }

    const closeRefStatusModalCross = document.getElementById('closeRefStatusModalCross');
    if (closeRefStatusModalCross) {
        closeRefStatusModalCross.addEventListener('click', () => {
            document.getElementById('refreshStatusModal')?.classList.remove('active', 'open');
        });
    }

    // 💾 手動保存ボタン（全テーブル・全タブ対応）
    document.querySelectorAll('.manual-save-btn, #manualSaveBtn').forEach(btn => {
        btn.addEventListener('click', () => {
            saveCurrentTermToStorage();
            if (typeof showToast === 'function') {
                showToast('💾 勤務表データをブラウザに保存しました！');
            }
        });
    });

    // 第1段階: 基本勤務表 自動生成ボタン（特殊勤務の自動割当は行わず、すべて○で保持）
    const solveBtn = document.getElementById('solveBtn') || document.getElementById('inputSolveBtn');
    function setSolveLoading(loading) {
        const btns = [document.getElementById('solveBtn'), document.getElementById('inputSolveBtn')];
        btns.forEach(btn => {
            if (!btn) return;
            btn.disabled = loading;
            if (loading) {
                btn.innerHTML = `
                    <svg class="animate-spin" style="width:16px;height:16px;margin-right:6px;display:inline-block;animation:spin 1s linear infinite;" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" style="opacity:0.25;"></circle>
                        <path fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    基本勤務表を計算中...
                `;
            } else {
                btn.innerHTML = `⚡ 勤務表を自動生成する`;
            }
        });
    }

    if (solveBtn) {
        solveBtn.addEventListener('click', () => {
        // ★ ユーザー指示: ⚡ 勤務表を自動生成するを押したタイミングで前ターム最終5日間実績を読み込んでいない場合は自動で前ターム最終5日間実績を読み込んでから作業を開始
        const hasPrevHistory = staffList.some(s => !s.isUnused && s.prevDays && s.prevDays.some(p => p && p.trim() !== ''));
        if (!hasPrevHistory) {
            const curDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
            const prevTerm = findPreviousTerm(curDate);
            if (prevTerm) {
                const applied = applyPreviousTermHistory(prevTerm, false);
                if (applied) {
                    showToast('🔗 直前の前ターム最終5日間実績を自動取込しました');
                    renderInputTable();
                }
            }
        }

            pushHistory(); // ★ 勤務表生成前の状態を記録し、「↩ 戻る」で元に戻せるようにする
            const term = getTermInfo();

            setSolveLoading(true);

            setTimeout(() => {
                try {
                    const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                    const term = getTermInfo();

                    const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
                    if (!isST && !isLife && currentFloor) {
                        loadLinkedSTData(curStartDate);
                        loadLinkedLifeData(curStartDate);
                    }
                    const stCoverage = getSTChiefCoverageDays(currentFloor, curStartDate);
                    const currentStrategyMode = nextPersistedStrategyMode('base', 4);
                    const currentStrategyLabel = BASE_STRATEGY_LABELS[currentStrategyMode] || '方式1: 標準';
                    const scheduler = new ShiftScheduler(staffList, {
                        standardHolidays: stdHolidayVal,
                        dates: term.dates,
                        dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                        isST: isST,
                        isSouth: isSouth,
                        isLife: isLife,
                        lifeDailyWork: getLinkedLifeDailyWork(),
                        stChiefWorkingDays: stCoverage.chiefDays,
                        stSubChiefWorkingDays: stCoverage.subChiefDays,
                        stDailyWork: getLinkedSTDailyWork(),
                        stDailyHeadCount: getLinkedSTDailyHeadCount(),
                        stDailyFtWork: getLinkedSTDailyFtWork(),
                        stDailyEarly: getLinkedSTDailyEarly(),
                        stDailyLate: getLinkedSTDailyLate(),
                        stDailyEve: getLinkedSTDailyEve(),
                        stFloorFtCount: getLinkedSTFloorFtCount(),
                        strategyMode: currentStrategyMode
                    });

                    // ★ ユーザー指示 (ver.28): 骨格生成後の最適日勤○からリフ昇格配置
                    const { pastHistory, futureHistory } = (typeof getObtainedRefreshHistory === 'function') ? getObtainedRefreshHistory(curStartDate) : { pastHistory: {}, futureHistory: {} };
                    const result = scheduler.solveBaseSchedule({
                        obtainedHistory: pastHistory,
                        futureHistory: futureHistory,
                        strategyMode: currentStrategyMode
                    });

                    setSolveLoading(false);

                    if (result.success) {
                        clearConflictHighlights();
                        // ★ 自動配分リフを通常文字・編集自由セル（isFixed: false）にし、履歴セットに同期
                        if (result.grid) {
                            for (let s = 0; s < NUM_STAFF; s++) {
                                if (!result.grid[s]) continue;
                                for (let d = 0; d < NUM_DAYS; d++) {
                                    const cell = result.grid[s][d];
                                    if (!cell) continue;
                                    const sym = cell.symbol || cell;
                                    const isRef = SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym);
                                    if (isRef && (!cell.isFixed || cell.isAutoAssignedRef)) {
                                        cell.isFixed = false;
                                        cell.isAutoAssignedRef = true;
                                        autoAssignedRefKeys.add(`${curStartDate}:${s},${d}`);
                                        if (staffList[s]) {
                                            autoAssignedStaffIds.add(`${curStartDate}:${staffList[s].id}`);
                                        }
                                    }
                                }
                            }
                        }
                        lastScheduler = scheduler;
                        lastSolveResult = result;
                        renderOutputTable(result.grid, result.stats);
                        renderStatsDashboard(result.stats);
                        switchTab('outputTab');
                        checkWorkAreaConstraints(false);
                        saveCurrentTermToStorage(); // ★ 生成データをブラウザに自動保存
                        showToast(`⚡ 基本勤務表を生成しました【${currentStrategyLabel}】（修正作業エリアで微調整を行ってください）`);
                    } else {
                        applyConflictHighlights(result.conflictCells);
                        showErrorModal(result.errors, {
                            title: '自動生成時の制約指摘・エラー検知',
                            subtitle: '希望枠との兼ね合いで一部制約を満たせない箇所があります（該当セルを青い網掛けで表示中）。',
                            desc: '内容をご確認の上修正するか、あえて無視して基本勤務表の自動生成を進めることができます。',
                            onForceSolve: () => {
                                try {
                                    // エラーを無視して基本勤務表を安全に強制生成！
                                    const freshScheduler = new ShiftScheduler(staffList, {
                                        standardHolidays: stdHolidayVal,
                                        dates: term.dates,
                                        dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                                        isST: isST,
                                        isSouth: isSouth,
                                        isLife: isLife,
                                        lifeDailyWork: getLinkedLifeDailyWork(),
                                        stChiefWorkingDays: stCoverage.chiefDays,
                                        stSubChiefWorkingDays: stCoverage.subChiefDays,
                                        stDailyWork: getLinkedSTDailyWork(),
                                        stDailyHeadCount: getLinkedSTDailyHeadCount(),
                                        stDailyFtWork: getLinkedSTDailyFtWork(),
                                        stDailyEarly: getLinkedSTDailyEarly(),
                                        stDailyLate: getLinkedSTDailyLate(),
                                        stDailyEve: getLinkedSTDailyEve(),
                                        stFloorFtCount: getLinkedSTFloorFtCount(),
                                        strategyMode: currentStrategyMode
                                    });
                                    const { pastHistory: fPast, futureHistory: fFuture } = (typeof getObtainedRefreshHistory === 'function') ? getObtainedRefreshHistory(curStartDate) : { pastHistory: {}, futureHistory: {} };
                                    const forceResult = freshScheduler.solveBaseSchedule({ force: true, obtainedHistory: fPast, futureHistory: fFuture, strategyMode: currentStrategyMode });
                                    if (forceResult && forceResult.grid) {
                                        for (let s = 0; s < NUM_STAFF; s++) {
                                            if (!forceResult.grid[s]) continue;
                                            for (let d = 0; d < NUM_DAYS; d++) {
                                                const cell = forceResult.grid[s][d];
                                                if (!cell) continue;
                                                const sym = cell.symbol || cell;
                                                const isRef = SYMBOLS.REF_SUMMER.includes(sym) || SYMBOLS.REF_WINTER.includes(sym);
                                                if (isRef && autoAssignedRefKeys.has(`${curStartDate}:${s},${d}`)) {
                                                    cell.isFixed = false;
                                                    cell.isAutoAssignedRef = true;
                                                }
                                            }
                                        }
                                        lastScheduler = freshScheduler;
                                        lastSolveResult = forceResult;
                                        renderOutputTable(forceResult.grid, forceResult.stats);
                                        renderStatsDashboard(forceResult.stats);
                                        switchTab('outputTab');
                                        checkWorkAreaConstraints(false);
                                        saveCurrentTermToStorage(); // ★ 強制生成データをブラウザに自動保存
                                        showToast(`⚡ エラーを無視して基本勤務表を生成しました【${currentStrategyLabel}】（修正作業エリアで微調整してください）`);
                                    } else {
                                        showToast('⚠️ 強制生成に失敗しました。希望枠を再度ご確認ください。');
                                    }
                                } catch (forceErr) {
                                    console.error('onForceSolve error:', forceErr);
                                    showToast(`⚠️ 強制生成中にエラーが発生しました: ${forceErr.message}`);
                                }
                            }
                        });
                    }
                } catch (err) {
                    setSolveLoading(false);
                    showErrorModal([`予期せぬエラーが発生しました: ${err.message}`]);
                }
            }, 80);
        });
    }

    // 第2段階: 特殊勤務を入れるボタン（早3名・遅1名・E2名・8時1名を割り当てて最終完成）

    // ★ 修正作業エリア（#outputTableBody）の現在のセル内容を100%吸い上げてグリッド化する関数
    function extractCurrentOutputGrid() {
        const tbody = document.getElementById('outputTableBody');
        if (!tbody) return null;
        const rows = tbody.querySelectorAll('tr');
        if (!rows || rows.length === 0) return null;

        const grid = [];
        for (let s = 0; s < NUM_STAFF; s++) {
            grid.push(new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false })));
        }

        const cells = tbody.querySelectorAll('td.day-cell[data-s][data-d]');
        if (cells.length === 0) return null;

        cells.forEach(td => {
            const s = parseInt(td.dataset.s, 10);
            const d = parseInt(td.dataset.d, 10);
            if (!isNaN(s) && !isNaN(d) && s >= 0 && s < NUM_STAFF && d >= 0 && d < NUM_DAYS) {
                const sym = td.textContent.trim();
                const isFixed = td.classList.contains('fixed-cell');
                grid[s][d] = {
                    symbol: sym,
                    isFixed: isFixed
                };
            }
        });
        return grid;
    }

    // ★ ver.43.0: 日曜日〜土曜日の7日間ごとにセル結合して週間実数合計セルHTMLを生成する共通ヘルパー
    function buildWeeklyRealSumCellsHtml(dailyRealArr, datesArr, numDaysVal, opt = {}) {
        const spans = (typeof getSunToSatWeekSpans === 'function')
            ? getSunToSatWeekSpans(datesArr, numDaysVal)
            : [Array.from({ length: numDaysVal }, (_, i) => i)];
        const bg = opt.bg || '#e0f2fe';
        const color = opt.color || '#0369a1';
        const borderBottom = opt.borderBottom || '1px solid #cbd5e1';
        let cells = '';
        spans.forEach((span, idx) => {
            if (!span || span.length === 0) return;
            const lastD = span[span.length - 1];
            const sum = Number(span.reduce((acc, d) => acc + (Number(dailyRealArr[d]) || 0), 0).toFixed(1));
            const disp = (sum % 1 === 0) ? sum : sum.toFixed(1);
            const thickCls = (typeof getDayBorderClass === 'function') ? getDayBorderClass(lastD) : '';
            const borderR = (idx < spans.length - 1) ? 'border-right:2px solid #475569;' : '';
            cells += `<td class="${thickCls} weekly-real-sum-cell" colspan="${span.length}" style="background:${bg}; color:${color}; font-weight:900; text-align:center; border-bottom:${borderBottom}; ${borderR} font-size:0.86rem;">${disp}</td>`;
        });
        return cells;
    }

    // ★ ver.43.1: 自動生成4方式・特殊勤務3方式ローテーション（localStorage永続化でリロード後も確実に次方式へ切替）
    const STRATEGY_SCOPE_KEY = (typeof currentFloor !== 'undefined' && currentFloor) ? currentFloor : (isST ? 'ST' : (isLife ? 'LIFE' : 'COMMON'));
    const BASE_STRATEGY_LABELS = [
        '方式1: 標準',
        '方式2: 後半・下部優先',
        '方式3: 厳しい日・希望集中優先',
        '方式4: 休日先決めバランス重視'
    ];
    const SPECIAL_STRATEGY_LABELS = [
        '方式1: 前半→後半',
        '方式2: 後半→前半',
        '方式3: 候補が少ない日優先'
    ];
    function nextPersistedStrategyMode(kind, mod) {
        const key = `shift_${kind}_strategy_idx_${STRATEGY_SCOPE_KEY}`;
        let cur = 0;
        try {
            const raw = localStorage.getItem(key);
            if (raw !== null && !isNaN(parseInt(raw, 10))) cur = parseInt(raw, 10);
        } catch (e) {}
        const mode = ((cur % mod) + mod) % mod;
        try { localStorage.setItem(key, String(cur + 1)); } catch (e) {}
        return mode;
    }

    function handleAssignSpecialDuties() {
        pushHistory(); // ★ 特殊勤務割り当て前の状態を記録し、「↩ 戻る」で元に戻せるようにする
        const btns = [document.getElementById('assignSpecialBtn'), document.getElementById('outputAssignSpecialBtn')];
        btns.forEach(b => {
            if (b) {
                b.disabled = true;
                b.innerHTML = `特殊勤務を配置中...`;
            }
        });

        setTimeout(() => {
            try {
                if (!lastScheduler) {
                    // 基本勤務表がまだない場合はまず第1段階を実行
                    const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                    const curStartDate3 = document.getElementById('termStartDate')?.value || currentWorkingStartDate;
                    const stCoverage3 = getSTChiefCoverageDays(currentFloor, curStartDate3);
                    lastScheduler = new ShiftScheduler(staffList, {
                        standardHolidays: stdHolidayVal,
                        dates: getTermInfo().dates,
                        dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                        isST: isST,
                        isSouth: isSouth,
                        isLife: isLife,
                        lifeDailyWork: getLinkedLifeDailyWork(),
                        stChiefWorkingDays: stCoverage3.chiefDays,
                        stSubChiefWorkingDays: stCoverage3.subChiefDays,
                        stDailyWork: getLinkedSTDailyWork(),
                        stDailyHeadCount: getLinkedSTDailyHeadCount(),
                        stDailyFtWork: getLinkedSTDailyFtWork(),
                        stDailyEarly: getLinkedSTDailyEarly(),
                    stDailyLate: getLinkedSTDailyLate(),
                    stDailyEve: getLinkedSTDailyEve(),
                        stFloorFtCount: getLinkedSTFloorFtCount()
                    });
                    const baseResult = lastScheduler.solveBaseSchedule();
                    if (!baseResult.success) {
                        btns.forEach(b => {
                            if (b) {
                                b.disabled = false;
                                b.innerHTML = `✨ 特殊勤務を入れる`;
                            }
                        });
                        applyConflictHighlights(baseResult.conflictCells);
                        showErrorModal(baseResult.errors);
                        return;
                    }
                }

                // 最新のスタッフ属性（係長・主任・副主任・8時可・0.5等）と日別加減枠を確実に同期してから特殊勤務を割り当てる
                lastScheduler.staffList = JSON.parse(JSON.stringify(staffList));
                lastScheduler.dayOffsets = [...dayOffsets];
                const curStartDate3 = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
                if (!isST && !isLife && currentFloor) {
                    loadLinkedSTData(curStartDate3);
                    lastScheduler.stDailyEarly = getLinkedSTDailyEarly();
                    lastScheduler.stDailyLate = getLinkedSTDailyLate();
                    lastScheduler.stDailyEve = getLinkedSTDailyEve();
                }

                // ★ ユーザーの手修正（修正作業エリアの微調整）を100%厳格保持するため、勝手な自動再生成は完全撤去！

                // ★ 修正作業エリアでユーザーが手動編集・微調整した最新のグリッドを確実に取得して適用！
                const domGrid = extractCurrentOutputGrid();
                if (domGrid && domGrid.length > 0) {
                    lastScheduler.grid = domGrid;
                } else if (lastSolveResult && lastSolveResult.grid) {
                    lastScheduler.grid = JSON.parse(JSON.stringify(lastSolveResult.grid));
                }

                const curSpecStrategyMode = nextPersistedStrategyMode('special', 3);
                const curSpecStrategyLabel = SPECIAL_STRATEGY_LABELS[curSpecStrategyMode] || '方式1: 前半→後半';

                const specialResult = lastScheduler.assignSpecialDutiesToGrid({
                    preserveGrid: true,
                    resetUnfixedSpecials: true,
                    specialStrategyMode: curSpecStrategyMode
                });
                if (typeof lastScheduler.autoFixOverallocatedEarlyDuties === 'function') {
                    lastScheduler.autoFixOverallocatedEarlyDuties();
                    specialResult.stats = lastScheduler.calculateStats();
                }
                btns.forEach(b => {
                    if (b) {
                        b.disabled = false;
                        b.innerHTML = `✨ 特殊勤務を入れる`;
                    }
                });

                if (specialResult.success) {
                    clearConflictHighlights();
                    lastSolveResult = specialResult;
                    renderOutputTable(specialResult.grid, specialResult.stats);
                    renderStatsDashboard(specialResult.stats);
                    switchTab('checkTab');
                    checkFinalConstraints(false);
                    saveCurrentTermToStorage(); // ★ 特殊勤務割当データを自動保存
                    const toastMsg = isSouth 
                        ? `✨ 南病棟の特殊勤務を割り当てました【${curSpecStrategyLabel}】` 
                        : `✨ 特殊勤務を割り当てました【${curSpecStrategyLabel}】`;
                    showToast(toastMsg);
                } else {
                    const term = getTermInfo();
                    const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                    const curGrid = (lastScheduler && lastScheduler.grid) ? lastScheduler.grid : (lastSolveResult ? lastSolveResult.grid : []);
                    const valRes = validateScheduleGrid(curGrid, staffList, {
                        dates: term.dates,
                        standardHolidays: stdHolidayVal,
                        isFinal: false,
                        isST: isST,
                        isSouth: isSouth,
                        isLife: isLife,
                        stStaffData: linkedStStaffData,
                        linkedStStaffData: linkedStStaffData
                    });
                    const conflictsToApply = (specialResult.conflictCells && specialResult.conflictCells.length > 0)
                        ? specialResult.conflictCells
                        : (valRes.conflictCells || []);
                    applyOutputConflictHighlights(conflictsToApply, specialResult.errors);

                    showErrorModal(specialResult.errors, {
                        title: '特殊勤務割当の指摘・エラー検知',
                        subtitle: '特殊勤務の候補者不足や制約との衝突があります（該当セルを青い網掛けで表示中）。',
                        desc: '内容をご確認の上修正するか、あえて無視して可能な限り特殊勤務を割り当てて「最終チェック&完成」へ進むことができます。',
                        onForceSpecial: () => {
                            // エラーを無視して特殊勤務を割り当て！
                            const forcedResult = lastScheduler.assignSpecialDutiesToGrid({
                                force: true,
                                preserveGrid: true,
                                resetUnfixedSpecials: true,
                                specialStrategyMode: curSpecStrategyMode
                            });
                            if (typeof lastScheduler.autoFixOverallocatedEarlyDuties === 'function') {
                                lastScheduler.autoFixOverallocatedEarlyDuties();
                                forcedResult.stats = lastScheduler.calculateStats();
                            }
                            lastSolveResult = forcedResult;
                            renderOutputTable(forcedResult.grid, forcedResult.stats);
                            renderStatsDashboard(forcedResult.stats);
                            switchTab('checkTab');
                            checkFinalConstraints(false);
                            saveCurrentTermToStorage(); // ★ 強制特殊勤務割当データを自動保存
                            showToast(`✨ エラーを無視して特殊勤務を割り当てました【${curSpecStrategyLabel}】（該当箇所はブルー網掛けで表示中）`);
                        }
                    });
                }
            } catch (err) {
                btns.forEach(b => {
                    if (b) {
                        b.disabled = false;
                        b.innerHTML = `✨ 特殊勤務を入れる`;
                    }
                });
                showErrorModal([`予期せぬエラーが発生しました: ${err.message}`]);
            }
        }, 80);
    }

    const assignSpecialBtn = document.getElementById('assignSpecialBtn');
    if (assignSpecialBtn) assignSpecialBtn.addEventListener('click', handleAssignSpecialDuties);

    const outputAssignSpecialBtn = document.getElementById('outputAssignSpecialBtn');
    if (outputAssignSpecialBtn) outputAssignSpecialBtn.addEventListener('click', handleAssignSpecialDuties);

    // ★ ユーザー指示: ブレ最小化ボタン（平日／休日／ST／生活期）
    const floorBalanceWeekdayBtn = document.getElementById('floorBalanceWeekdayBtn');
    if (floorBalanceWeekdayBtn) floorBalanceWeekdayBtn.addEventListener('click', handleFloorBalanceWeekday);

    const floorBalanceWeekendBtn = document.getElementById('floorBalanceWeekendBtn');
    if (floorBalanceWeekendBtn) floorBalanceWeekendBtn.addEventListener('click', handleFloorBalanceWeekend);

    const floorBalanceBtn = document.getElementById('floorBalanceBtn');
    if (floorBalanceBtn) floorBalanceBtn.addEventListener('click', handleFloorBalanceWeekday); // 互換性フォールバック

    const stBalanceBtn = document.getElementById('stBalanceBtn');
    if (stBalanceBtn) stBalanceBtn.addEventListener('click', handleSTBalance);

    const lifeBalanceVisitBtn = document.getElementById('lifeBalanceVisitBtn');
    if (lifeBalanceVisitBtn) lifeBalanceVisitBtn.addEventListener('click', handleLifeBalanceVisit);

    const lifeBalanceTsushoBtn = document.getElementById('lifeBalanceTsushoBtn');
    if (lifeBalanceTsushoBtn) lifeBalanceTsushoBtn.addEventListener('click', handleLifeBalanceTsusho);

    // ==========================================
    // ★ ST所属スタッフ連携データ管理（各病棟テーブルへの参照表示 & 実数合算用）
    // ==========================================
    let linkedStStaffData = null; // { staffList: [...], grid: [...] }

    function loadLinkedSTData(startDate) {
        if (isST || isLife || !currentFloor) {
            linkedStStaffData = null;
            return;
        }
        const targetDate = startDate || currentWorkingStartDate || '2026-04-01';
        const stKey = `shift_schedule_st_term_${targetDate}`;

        // 1. 各種ソースからSTデータ・スタッフマスターを取得
        let rawTerm = localStorage.getItem(stKey);
        if (!window._cloudMem) window._cloudMem = new Map();
        if (!rawTerm && window._cloudMem.has(stKey)) {
            rawTerm = window._cloudMem.get(stKey);
        }
        // 他のSTタームキーも走査フォールバック
        if (!rawTerm) {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith('shift_schedule_st_term_')) {
                    const candidate = localStorage.getItem(k);
                    if (candidate) {
                        try {
                            const parsed = JSON.parse(candidate);
                            if (parsed && Array.isArray(parsed.staffList) && parsed.staffList.some(s => s.floor === currentFloor || (s.floor && s.floor.includes(currentFloor)))) {
                                rawTerm = candidate;
                                break;
                            }
                        } catch (e) {}
                    }
                }
            }
        }

        let rawMaster = localStorage.getItem('shift_schedule_st_staff_master');
        let masterStaffList = null;
        if (rawMaster) {
            try { masterStaffList = JSON.parse(rawMaster); } catch (e) {}
        }

        let termData = null;
        if (rawTerm) {
            try { termData = JSON.parse(rawTerm); } catch (e) {}
        }

        // 2. クラウド同期バックグラウンド取得（まだタームデータまたはマスターがない場合、あるいは最新確認）
        if (!rawTerm && !window._stFetchInFlight) {
            window._stFetchInFlight = true;
            fetch(`/api/cloud_sync?deptId=st&t=${Date.now()}`, { cache: 'no-store' })
                .then(r => r.ok ? r.json() : null)
                .then(res => {
                    window._stFetchInFlight = false;
                    const cloudState = res && (res.cloudState || res.data);
                    if (cloudState) {
                        if (cloudState.terms && cloudState.terms[targetDate]) {
                            window._cloudMem.set(stKey, JSON.stringify(cloudState.terms[targetDate]));
                        }
                        if (cloudState.staffMaster) {
                            try { localStorage.setItem('shift_schedule_st_staff_master', JSON.stringify(cloudState.staffMaster)); } catch (e) {}
                        }
                        loadLinkedSTData(targetDate);
                        if (lastSolveResult && lastSolveResult.grid) {
                            const currentStats = lastScheduler ? lastScheduler.calculateStats(lastSolveResult.grid) : null;
                            if (currentStats) {
                                renderOutputTable(lastSolveResult.grid, currentStats);
                                renderStatsDashboard(currentStats);
                            }
                        }
                    }
                })
                .catch(() => { window._stFetchInFlight = false; });
        }

        // 3. STスタッフ一覧の構築（termData, masterStaffList, または DEFAULT_STAFF_MASTERS['st'] から）
        let baseStaffList = (termData && Array.isArray(termData.staffList))
            ? termData.staffList
            : (Array.isArray(masterStaffList)
                ? masterStaffList
                : ((typeof DEFAULT_STAFF_MASTERS !== 'undefined' && Array.isArray(DEFAULT_STAFF_MASTERS['st']))
                    ? DEFAULT_STAFF_MASTERS['st']
                    : []));

        // マスターの設定（floor, name, isHalf, isFullTime等）をマージ
        if (Array.isArray(masterStaffList)) {
            masterStaffList.forEach((ms, idx) => {
                if (baseStaffList[idx]) {
                    if (ms.floor !== undefined) baseStaffList[idx].floor = ms.floor;
                    if (ms.name) baseStaffList[idx].name = ms.name;
                    if (ms.isUnused !== undefined) baseStaffList[idx].isUnused = ms.isUnused;
                    if (ms.isHalf !== undefined) baseStaffList[idx].isHalf = ms.isHalf;
                    if (ms.isFullTime !== undefined) baseStaffList[idx].isFullTime = ms.isFullTime;
                    if (ms.isChief !== undefined) baseStaffList[idx].isChief = ms.isChief;
                    if (ms.isSubChief !== undefined) baseStaffList[idx].isSubChief = ms.isSubChief;
                }
            });
        }

        // 該当フロアのSTスタッフを抽出
        let matchingStaff = [];
        let matchingGrid = [];

        baseStaffList.forEach((st, idx) => {
            const isMatchFloor = (!st.isUnused && (st.floor === currentFloor || (st.floor && st.floor.includes(currentFloor))));
            if (isMatchFloor) {
                matchingStaff.push(st);
                if (termData && termData.outputGrid && termData.outputGrid[idx]) {
                    matchingGrid.push(termData.outputGrid[idx]);
                } else if (st.days && Array.isArray(st.days)) {
                    matchingGrid.push(st.days.map(dSym => ({ symbol: dSym, isFixed: false })));
                } else {
                    matchingGrid.push(null);
                }
            }
        });

        // ★ もしSTスタッフが抽出できなかった場合の公認デフォルトフォールバック
        // （1F: 1〜4, 2F: 5〜8, 3F: 9〜12, 南: 13〜16）
        if (matchingStaff.length === 0) {
            const startIdx = (currentFloor === '1F' ? 1 : (currentFloor === '2F' ? 5 : (currentFloor === '3F' ? 9 : 13)));
            for (let i = 0; i < 4; i++) {
                const sId = startIdx + i;
                const defSt = {
                    id: sId,
                    name: `スタッフ ${String(sId).padStart(2, '0')}`,
                    floor: currentFloor,
                    isUnused: false,
                    isHalf: (i === 0), // スタッフ01等は0.5
                    isFullTime: true,
                    days: new Array(NUM_DAYS).fill('')
                };
                matchingStaff.push(defSt);
                matchingGrid.push(null);
            }
        }

        // 各日の勤務記号が空の場合の基本勤務記号解決（平準化初期パターン）
        // STは4名で週休2日（4週8休）。各階2〜3名が常時出勤するよう公休を分散配置！
        // mIdx 0: 月・土休
        // mIdx 1: 火・日休
        // mIdx 2: 水・土休
        // mIdx 3: 木・金休 (第1・3週木金、第2・4週金日など均等化)
        const term = getTermInfo(targetDate);
        const resolvedGrid = matchingStaff.map((st, mIdx) => {
            const rawRow = matchingGrid[mIdx];
            const row = [];
            const offPatternIdx = mIdx % 4;
            for (let d = 0; d < NUM_DAYS; d++) {
                let cellVal = rawRow ? rawRow[d] : null;
                let sym = (cellVal && typeof cellVal === 'object') ? (cellVal.symbol || '') : (cellVal || '');
                if (!sym && st.days && st.days[d]) sym = st.days[d];
                if (!sym) {
                    // ★ ユーザー指示: ST予定が未入力の時は勝手に'○'を入れず空欄''のまま保持する！
                    sym = '';
                }
                row.push({
                    symbol: sym,
                    isFixed: false
                });
            }
            return row;
        });

        linkedStStaffData = {
            staffList: matchingStaff,
            grid: resolvedGrid
        };
    }

    // ★ ST所属スタッフの日別出勤実数を取得（PT・OTの配分均等化に反映用）
    function getLinkedSTDailyWork() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stWork = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused || st.isZeroCount) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? c.symbol : (c || '');
                if (isWorkSymbol(sym) && sym !== '研' && sym !== '張') {
                    stWork[d] += (st.isHalf ? 0.5 : 1.0);
                } else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') {
                    stWork[d] += (st.isHalf ? 0.25 : 0.5);
                }
            }
        });
        return stWork;
    }

    // ★ ST所属スタッフの日別出勤人数（頭数）を取得（0.5トグルの人でも出勤人数は1）
    function getLinkedSTDailyHeadCount() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stHead = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused || st.isZeroCount) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? c.symbol : (c || '');
                if (isWorkSymbol(sym) && sym !== '研' && sym !== '張') {
                    stHead[d] += 1.0; // ★ 0.5トグルONでも出勤人数は1！
                } else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') {
                    stHead[d] += (st.isHalf ? 0.25 : 0.5);
                }
            }
        });
        return stHead;
    }

    // ★ ST専従スタッフの日別出勤数を取得（PT・OT・ST専従3名以上制約用）
    function getLinkedSTDailyFtWork() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stFtWork = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused || !st.isFullTime) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? c.symbol : (c || '');
                if (isWorkSymbol(sym) && sym !== '張') {
                    stFtWork[d]++;
                }
            }
        });
        return stFtWork;
    }

    // ★ ST早番スタッフの日別出勤数を取得（各病棟テーブルの早番連携用）
    function getLinkedSTDailyEarly() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stEarly = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                const wish = (st.days && st.days[d]) ? st.days[d] : '';
                if (sym === '早' || wish === '早') {
                    stEarly[d]++;
                }
            }
        });
        return stEarly;
    }

    // ★ ST遅番スタッフの日別出勤数を取得（各病棟テーブルの遅番連携用）
    function getLinkedSTDailyLate() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stLate = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                const wish = (st.days && st.days[d]) ? st.days[d] : '';
                if (sym === '遅' || wish === '遅') {
                    stLate[d]++;
                }
            }
        });
        return stLate;
    }

    // ★ ST E番スタッフの日別出勤数を取得（各病棟テーブルのE連携用）
    function getLinkedSTDailyEve() {
        if (!linkedStStaffData || !linkedStStaffData.staffList || !linkedStStaffData.grid) return null;
        const stEve = new Array(NUM_DAYS).fill(0);
        linkedStStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused) return;
            const row = linkedStStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                const wish = (st.days && st.days[d]) ? st.days[d] : '';
                if (sym === 'E' || sym === 'イ' || sym === 'イブ' || wish === 'E' || wish === 'イ' || wish === 'イブ') {
                    stEve[d]++;
                }
            }
        });
        return stEve;
    }

    // ★ ST所属スタッフのうち専従スタッフの総数
    function getLinkedSTFloorFtCount() {
        if (!linkedStStaffData || !linkedStStaffData.staffList) return 0;
        return linkedStStaffData.staffList.filter(st => !st.isUnused && st.isFullTime).length;
    }

    // ==========================================
    // ★ 生活期ハ応援連携データ管理（1F:ハ1, 2F:ハ2, 3F:ハ3, 南:ハ南 の実数+0.5合算用）
    // ==========================================
    let linkedLifeStaffData = null; // { staffList: [...], grid: [...] }

    function loadLinkedLifeData(startDate) {
        if (isLife || !currentFloor) {
            linkedLifeStaffData = null;
            return;
        }
        const targetDate = startDate || currentWorkingStartDate || '2026-04-01';
        const lifeKey = `shift_schedule_life_term_${targetDate}`;
        const targetHas = (currentFloor === '1F' ? ['ハ1'] : (currentFloor === '2F' ? ['ハ2'] : (currentFloor === '3F' ? ['ハ3'] : (currentFloor === '南' ? ['ハ4', 'ハ南'] : []))));
        if (targetHas.length === 0) {
            linkedLifeStaffData = null;
            return;
        }

        // 1. 各種ソースから生活期データ・スタッフマスターを取得
        let rawTerm = localStorage.getItem(lifeKey);
        if (!window._cloudMem) window._cloudMem = new Map();
        if (!rawTerm && window._cloudMem.has(lifeKey)) {
            rawTerm = window._cloudMem.get(lifeKey);
        }
        // 他の生活期タームキーも検索フォールバック
        if (!rawTerm) {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith('shift_schedule_life_term_')) {
                    const candidate = localStorage.getItem(k);
                    if (candidate) {
                        try {
                            const parsed = JSON.parse(candidate);
                            if (parsed && Array.isArray(parsed.staffList) && parsed.staffList.some(s => targetHas.includes(s.haSection))) {
                                rawTerm = candidate;
                                break;
                            }
                        } catch (e) {}
                    }
                }
            }
        }

        let rawMaster = localStorage.getItem('shift_schedule_life_staff_master');
        let masterStaffList = null;
        if (rawMaster) {
            try { masterStaffList = JSON.parse(rawMaster); } catch (e) {}
        }

        let termData = null;
        if (rawTerm) {
            try { termData = JSON.parse(rawTerm); } catch (e) {}
        }

        // 2. クラウド同期バックグラウンド取得（存在しない場合）
        if (!rawTerm && !window._lifeFetchInFlight) {
            window._lifeFetchInFlight = true;
            fetch(`/api/cloud_sync?deptId=life&t=${Date.now()}`, { cache: 'no-store' })
                .then(r => r.ok ? r.json() : null)
                .then(res => {
                    window._lifeFetchInFlight = false;
                    const cloudState = res && (res.cloudState || res.data);
                    if (cloudState) {
                        if (cloudState.terms && cloudState.terms[targetDate]) {
                            window._cloudMem.set(lifeKey, JSON.stringify(cloudState.terms[targetDate]));
                        }
                        if (cloudState.staffMaster) {
                            try { localStorage.setItem('shift_schedule_life_staff_master', JSON.stringify(cloudState.staffMaster)); } catch (e) {}
                        }
                        loadLinkedLifeData(targetDate);
                        if (lastSolveResult && lastSolveResult.grid) {
                            const currentStats = lastScheduler ? lastScheduler.calculateStats(lastSolveResult.grid) : null;
                            if (currentStats) {
                                renderOutputTable(lastSolveResult.grid, currentStats);
                                renderStatsDashboard(currentStats);
                            }
                        }
                    }
                })
                .catch(() => { window._lifeFetchInFlight = false; });
        }

        // 3. 生活期スタッフ一覧の構築（termData, masterStaffList, またはデフォルト標準定義から）
        let baseStaffList = (termData && Array.isArray(termData.staffList)) ? termData.staffList : (Array.isArray(masterStaffList) ? masterStaffList : []);

        // マスターの設定（haSection）をマージ
        if (Array.isArray(masterStaffList)) {
            masterStaffList.forEach((ms, idx) => {
                if (baseStaffList[idx]) {
                    if (ms.haSection !== undefined) baseStaffList[idx].haSection = ms.haSection;
                    if (ms.name) baseStaffList[idx].name = ms.name;
                    if (ms.isUnused !== undefined) baseStaffList[idx].isUnused = ms.isUnused;
                }
            });
        }

        // 該当フロアのハ応援スタッフを抽出
        let matchingStaff = [];
        let matchingGrid = [];

        baseStaffList.forEach((st, idx) => {
            if (!st.isUnused && targetHas.includes(st.haSection)) {
                matchingStaff.push(st);
                if (termData && termData.outputGrid && termData.outputGrid[idx]) {
                    matchingGrid.push(termData.outputGrid[idx]);
                } else if (st.days && Array.isArray(st.days)) {
                    matchingGrid.push(st.days.map(dSym => ({ symbol: dSym, isFixed: false })));
                } else {
                    matchingGrid.push(null);
                }
            }
        });

        // ★ もし生活期でまだハトグル設定されていない場合の公認デフォルトフォールバック
        // （1F: ハ1, 2F: ハ2, 3F: ハ3, 南: ハ4/ハ南）
        if (matchingStaff.length === 0) {
            const defaultHaName = targetHas[0];
            const defaultHaStaff = {
                id: (defaultHaName === 'ハ1' ? 41 : (defaultHaName === 'ハ2' ? 42 : (defaultHaName === 'ハ3' ? 43 : 44))),
                name: `生活期 ${defaultHaName}`,
                haSection: defaultHaName,
                isUnused: false,
                days: new Array(NUM_DAYS).fill('')
            };
            matchingStaff.push(defaultHaStaff);
            matchingGrid.push(null);
        }

        // 各日の勤務記号が空の場合の基本勤務記号解決
        // ハ1・ハ2: 土日休みの固定、平日○
        // ハ3・ハ4: 通所（日曜日休の固定、月〜土○）
        const term = getTermInfo(targetDate);
        const resolvedGrid = matchingStaff.map((st, mIdx) => {
            const rawRow = matchingGrid[mIdx];
            const row = [];
            const isWeekendOff = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
            for (let d = 0; d < NUM_DAYS; d++) {
                let cellVal = rawRow ? rawRow[d] : null;
                let sym = (cellVal && typeof cellVal === 'object') ? (cellVal.symbol || '') : (cellVal || '');
                if (!sym && st.days && st.days[d]) sym = st.days[d];
                if (!sym) {
                    // ★ ユーザー指示: まだ予定を入れていない時は勝手に'○'を入れず空欄''のまま保持する！
                    sym = '';
                }
                const isFixed = (cellVal && typeof cellVal === 'object') ? !!cellVal.isFixed : false;
                row.push({ symbol: sym, isFixed: isFixed });
            }
            return row;
        });

        linkedLifeStaffData = {
            staffList: matchingStaff,
            grid: resolvedGrid
        };
    }

    function getLinkedLifeDailyWork() {
        if (!linkedLifeStaffData || !linkedLifeStaffData.staffList || !linkedLifeStaffData.grid) return null;
        const lifeWork = new Array(NUM_DAYS).fill(0);
        linkedLifeStaffData.staffList.forEach((st, idx) => {
            if (st.isUnused || st.isZeroCount) return;
            const row = linkedLifeStaffData.grid[idx] || [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const c = row[d] || { symbol: '' };
                const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                const wish = (st.days && st.days[d]) ? st.days[d] : '';
                const activeSym = sym || wish;
                if (isWorkSymbol(activeSym) && activeSym !== '研' && activeSym !== '張') {
                    lifeWork[d] += 0.5; // ★ 生活期ハ応援スタッフが出勤している日は実数に0.5加算！
                } else if (activeSym === '○/休' || activeSym === '休/○' || activeSym === '○/有' || activeSym === '有/○' || activeSym === '〇/休' || activeSym === '休/〇' || activeSym === '〇/有' || activeSym === '有/〇') {
                    lifeWork[d] += 0.25;
                }
            }
        });
        return lifeWork;
    }

    // 出力テーブル描画（画像3のメリハリある罫線と「※/※※～※/※※勤務表」タイトルを反映）

    // ★ グリッドから正確な stats（staffStats, daily等）を再計算する安全ヘルパー
    function calculateGridStats(grid) {
        if (!grid || !Array.isArray(grid) || grid.length === 0) return null;
        try {
            const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
            const term = getTermInfo(curStartDate);
            let scheduler = lastScheduler;
            if (!scheduler || typeof scheduler.calculateStats !== 'function') {
                scheduler = new ShiftScheduler(staffList, {
                    dates: term.dates,
                    numDays: term.numDays,
                    floor: currentFloor,
                    isLife: isLife,
                    isST: isST,
                    isSouth: isSouth,
                    dayOffsets: [...dayOffsets]
                });
            }
            scheduler.grid = grid;
            return scheduler.calculateStats();
        } catch (e) {
            console.warn('calculateGridStats warning:', e);
            return null;
        }
    }

    function renderOutputTable(grid, stats) {
        const thead = document.getElementById('outputTableHead');
        const tbody = document.getElementById('outputTableBody');
        const tfoot = document.getElementById('outputTableFoot');
        if (!thead || !tbody || !tfoot) return;

        // ★ TDZ防止: 関数の冒頭で currentGrid を最優先かつ安全に初期化
        const currentGrid = grid || (lastSolveResult && lastSolveResult.grid) || [];

        // ★ stats が渡されていない場合、currentGrid から自動的に完全再計算（公休0バグ・クラッシュを物理防止！）
        if (!stats || !stats.staffStats) {
            stats = calculateGridStats(currentGrid);
        }

        // ★ 病棟テーブル描画時、ST所属スタッフ及び生活期ハ応援データを確実に最新化
        if (!isST && !isLife && currentFloor) {
            loadLinkedSTData();
            loadLinkedLifeData();
            if (lastScheduler && typeof lastScheduler.autoFixOverallocatedEarlyDuties === 'function') {
                lastScheduler.autoFixOverallocatedEarlyDuties();
            }
        }

        const term = getTermInfo();
        const outputRemarksWidth = calcRemarksColWidth(staffList);

        // ★ ver.38.0: 修正作業エリア用の前ターム最終7日間（実日付・曜日）情報
        const prevDateInfos = [];
        const firstDateBase = (term.dates && term.dates[0] && term.dates[0].dateObj) ? new Date(term.dates[0].dateObj.getTime()) : null;
        const wdNames = ['日', '月', '火', '水', '木', '金', '土'];
        for (let p = 0; p < 7; p++) {
            if (firstDateBase) {
                const pd = new Date(firstDateBase.getTime());
                pd.setDate(pd.getDate() - (7 - p));
                const dow = pd.getDay();
                prevDateInfos.push({
                    label: `${pd.getMonth() + 1}/${pd.getDate()}`,
                    weekday: wdNames[dow],
                    isSat: dow === 6,
                    isSun: dow === 0
                });
            } else {
                prevDateInfos.push({ label: `前${7 - p}`, weekday: '', isSat: false, isSun: false });
            }
        }

        const buildHeaderBase = (includePrev7) => {
            let h = `
                <tr>
                    <th class="sticky-col-1 border-thick-bottom" rowspan="2">${isST ? '階' : 'No'}</th>
                    <th class="sticky-col-2 border-thick-right border-thick-bottom" rowspan="2">氏名</th>
                    ${includePrev7 ? '<th class="prev-col-header border-thick-right" colspan="7">前ターム最終7日間実績</th>' : ''}
                    <th colspan="${NUM_DAYS}" class="border-thick-right border-thick-bottom" style="font-size:0.95rem; font-weight:800; background:#f8fafc; color:#1e293b;">${term.title}</th>
                    <th colspan="9" class="border-thick-bottom" style="background:#e0f2fe; color:#0369a1; font-weight:800;">勤務・休暇 集計 ＆ 備考</th>
                </tr>
                <tr>
            `;
            if (includePrev7) {
                for (let p = 0; p < 7; p++) {
                    const pInfo = prevDateInfos[p];
                    const pColor = pInfo.isSun ? '#dc2626' : (pInfo.isSat ? '#2563eb' : '#5b21b6');
                    const pThick = (p === 6) ? 'border-thick-right' : '';
                    h += `<th class="prev-col-header border-thick-bottom ${pThick}" style="width:42px; min-width:42px; max-width:42px; font-size:0.74rem; color:${pColor}; padding:2px;">
                        <div>${pInfo.label}</div>
                        <div style="font-size:0.68rem;">${pInfo.weekday}</div>
                    </th>`;
                }
            }
            for (let d = 0; d < NUM_DAYS; d++) {
                const dateInfo = term.dates[d];
                const cls = dateInfo.wIdx === 5 ? 'header-sat' : ((dateInfo.wIdx === 6 || dateInfo.isHoliday) ? 'header-sun' : '');
                const thickCls = getDayBorderClass(d);
                h += `<th class="${cls} ${thickCls} border-thick-bottom header-day-col col-day-fixed" style="width:52px; min-width:52px; max-width:52px;" title="${dateInfo.label} (${dateInfo.weekday})${dateInfo.isHoliday ? ' 祝日' : ''}">
                    <div class="day-label">${dateInfo.label}</div>
                    <div class="day-weekday"><small>${dateInfo.weekday}</small></div>
                    ${renderDayOffsetCtrl(d)}
                </th>`;
            }
            h += `
                    <th title="出勤日数" class="border-thick-bottom" style="background:#f1f5f9;">出勤</th>
                    <th title="公休日数" class="border-thick-bottom" style="background:#f1f5f9; color:#1e293b;">公休</th>
                    <th title="有給休暇日数" class="border-thick-bottom" style="background:#f1f5f9; color:#1e293b; font-weight:800;">有休</th>
                    <th title="リフレッシュ休暇日数" class="border-thick-bottom" style="background:#f1f5f9; color:#1e293b;">リフ</th>
                    <th title="早番回数" class="border-thick-bottom" style="background:#f1f5f9;">早</th>
                    <th title="遅番回数" class="border-thick-bottom" style="background:#f1f5f9;">遅</th>
                    <th title="イブニング回数" class="border-thick-bottom" style="background:#f1f5f9;">E</th>
                    <th title="8時開始回数" class="border-thick-bottom" style="background:#f1f5f9;">8時</th>
                    <th title="委員会・用事等の備考メモ" class="border-thick-bottom remarks-header" style="background:#f8fafc; color:#1e293b; min-width:${outputRemarksWidth}px; width:${outputRemarksWidth}px; max-width:none; white-space:nowrap;">備考（メモ）</th>
                </tr>
            `;
            return h;
        };

        const renderPrev7Cells = (staffObj, bgStyle = '', borderBottomStyle = '') => {
            const pArr = (staffObj && Array.isArray(staffObj.prevDays)) ? staffObj.prevDays : [];
            const p7 = pArr.length >= 7 ? pArr.slice(-7) : [...new Array(7 - pArr.length).fill(''), ...pArr];
            let htmlP = '';
            for (let p = 0; p < 7; p++) {
                const pVal = p7[p] ? String(p7[p]).replace(/[◦•･◯〇●]/g, '○') : '';
                const pThick = (p === 6) ? 'border-thick-right' : '';
                htmlP += `<td class="prev-col-cell text-center ${pThick}" style="width:42px; min-width:42px; max-width:42px; font-size:0.78rem; color:#64748b; ${bgStyle} ${borderBottomStyle}">${escapeHtmlText(pVal)}</td>`;
            }
            return htmlP;
        };

        const validStaffIndices = [];
        for (let s = 0; s < NUM_STAFF; s++) {
            if (!staffList[s].isUnused) validStaffIndices.push(s);
        }

        const validStaffStats = stats.staffStats.filter(s => !s.isUnused);
        const totalWorkSum = validStaffStats.reduce((acc, s) => acc + s.workDays, 0);
        const totalOffSum = validStaffStats.reduce((acc, s) => acc + s.offDays, 0);
        const totalPaidSum = validStaffStats.reduce((acc, s) => acc + s.paidDays, 0);
        const totalRefSum = validStaffStats.reduce((acc, s) => acc + s.refDays, 0);
        const totalEarlySum = validStaffStats.reduce((acc, s) => acc + s.early, 0);
        const totalLateSum = validStaffStats.reduce((acc, s) => acc + s.late, 0);
        const totalEveSum = validStaffStats.reduce((acc, s) => acc + s.eve, 0);
        const totalH8Sum = validStaffStats.reduce((acc, s) => acc + s.h8, 0);

        const checkThead = document.getElementById('checkTableHead');
        const checkTbody = document.getElementById('checkTableBody');
        const checkTfoot = document.getElementById('checkTableFoot');

        // =========================================================================
        // ★ STテーブル専用描画 (ver.38.0):
        //   ・上部固定(thead): 全階合計（出勤合計・実数合計・早）
        //   ・本体(tbody): 1階勤務→1階集計 → 2階勤務→2階集計 → 3階勤務→3階集計 → 南勤務→南集計
        // =========================================================================
        if (isST) {
            const stFloors = [
                { key: '1F', label: '1階', bg: '#f0f8ff', headerBg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' },
                { key: '2F', label: '2階', bg: '#fff8f0', headerBg: '#ffedd5', color: '#c2410c', border: '#fed7aa' },
                { key: '3F', label: '3階', bg: '#f2fcf5', headerBg: '#dcfce7', color: '#15803d', border: '#bbf7d0' },
                { key: '南', label: '南', bg: '#faf5ff', headerBg: '#f3e8ff', color: '#7e22ce', border: '#e9d5ff' }
            ];

            // ★ ver.40.8: STテーブルの記号カウントを集計データページと100%完全統一（出張0・半休0.5・プラス補正反映・未設定スタッフ漏れ＆二重カウント防止）
            const calcStCellAmt = (st, cell) => {
                const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : String(cell || '');
                let w = 0;
                if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                const factor = st.isZeroCount ? 0 : (st.isHalf ? 0.5 : 1.0);
                return { work: w, real: w * factor, isEarly: sym === '早' };
            };

            const matchedStaffSet = new Set();
            const floorDataList = [];
            const allFloorsWork = new Array(NUM_DAYS).fill(0);
            const allFloorsReal = new Array(NUM_DAYS).fill(0);
            const allFloorsEarly = new Array(NUM_DAYS).fill(0);

            // 全階合計は全有効スタッフを1人1回ずつ直接集計（未設定スタッフ漏れ＆複数階二重カウントを完全防止）
            validStaffIndices.forEach(s => {
                const st = staffList[s];
                if (!st || st.isUnused) return;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const cell = grid[s] ? grid[s][d] : null;
                    const a = calcStCellAmt(st, cell);
                    allFloorsWork[d] += a.work;
                    allFloorsReal[d] += a.real;
                    if (a.isEarly) allFloorsEarly[d]++;
                }
            });
            for (let d = 0; d < NUM_DAYS; d++) {
                const stOff = (Array.isArray(dayOffsets) && dayOffsets[d]) ? Number(dayOffsets[d]) : 0;
                if (stOff > 0) allFloorsReal[d] = Math.max(0, allFloorsReal[d] - stOff);
                allFloorsWork[d] = Number(allFloorsWork[d].toFixed(1));
                allFloorsReal[d] = Number(allFloorsReal[d].toFixed(1));
            }

            stFloors.forEach((fl) => {
                const flStaffIndices = validStaffIndices.filter(s => {
                    const st = staffList[s];
                    if (!st) return false;
                    const flVal = (st.floor || '').trim();
                    const isMatch = (flVal === fl.key || flVal === fl.label || flVal.includes(fl.key) || flVal.includes(fl.label));
                    if (isMatch) matchedStaffSet.add(s);
                    return isMatch;
                });

                flStaffIndices.sort((a, b) => {
                    const getRoleRank = (s) => {
                        const st = staffList[s];
                        if (st.isSectionChief) return 1;
                        if (st.isChief) return 2;
                        if (st.isSubChief) return 3;
                        return 4;
                    };
                    const rankA = getRoleRank(a);
                    const rankB = getRoleRank(b);
                    if (rankA !== rankB) return rankA - rankB;
                    return a - b;
                });

                const dWork = new Array(NUM_DAYS).fill(0);
                const dReal = new Array(NUM_DAYS).fill(0);
                const dEarly = new Array(NUM_DAYS).fill(0);

                flStaffIndices.forEach(s => {
                    const st = staffList[s];
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const cell = grid[s] ? grid[s][d] : null;
                        const a = calcStCellAmt(st, cell);
                        dWork[d] += a.work;
                        dReal[d] += a.real;
                        if (a.isEarly) dEarly[d]++;
                    }
                });
                for (let d = 0; d < NUM_DAYS; d++) {
                    dWork[d] = Number(dWork[d].toFixed(1));
                    dReal[d] = Number(dReal[d].toFixed(1));
                }

                floorDataList.push({ fl, flStaffIndices, dWork, dReal, dEarly });
            });

            const totalWorkAll = Number(allFloorsWork.reduce((a, b) => a + b, 0).toFixed(1));
            const totalRealAll = Number(allFloorsReal.reduce((a, b) => a + b, 0).toFixed(1));
            const totalEarlyAll = allFloorsEarly.reduce((a, b) => a + b, 0);

            const buildStSummaryRows = (includePrev7) => {
                const prevPad = includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7" style="background:#f1f5f9;"></td>' : '';
                let sHtml = '';
                sHtml += `<tr class="sticky-summary-row" style="background:#f1f5f9; font-weight:800;">
                    <th class="sticky-col-1" rowspan="4" style="background:#e2e8f0 !important; color:#0f172a; font-size:0.85rem; font-weight:800; vertical-align:middle; text-align:center; border-right:1px solid #cbd5e1; border-bottom:3px solid #334155 !important;">全階<br>合計</th>
                    <th class="sticky-col-2 border-thick-right" style="background:#f1f5f9 !important; text-align:center; color:#0f172a;">出勤合計</th>
                    ${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const thickCls = getDayBorderClass(d);
                    sHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:900; color:#0f172a; text-align:center;">${allFloorsWork[d]}</td>`;
                }
                sHtml += `<td style="font-weight:900; color:#0f172a; text-align:center;">${totalWorkAll}</td><td colspan="8"></td></tr>`;

                sHtml += `<tr class="sticky-summary-row" style="background:#f1f5f9; font-weight:800;">
                    <th class="sticky-col-2 border-thick-right" style="background:#f1f5f9 !important; text-align:center; color:#0369a1;">実数合計</th>
                    ${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const thickCls = getDayBorderClass(d);
                    sHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:900; color:#0369a1; text-align:center;">${Number(allFloorsReal[d].toFixed(1))}</td>`;
                }
                sHtml += `<td style="font-weight:900; color:#0369a1; text-align:center;">${Number(totalRealAll.toFixed(1))}</td><td colspan="8"></td></tr>`;

                sHtml += `<tr class="sticky-summary-row weekly-real-sum-row" style="background:#e0f2fe; font-weight:800;">
                    <th class="sticky-col-2 border-thick-right" style="background:#e0f2fe !important; text-align:center; color:#0369a1;">週間実数合計</th>
                    ${prevPad}${buildWeeklyRealSumCellsHtml(allFloorsReal, term.dates, NUM_DAYS, { bg: '#e0f2fe', color: '#0369a1' })}
                    <td style="font-weight:900; color:#0369a1; text-align:center; background:#e0f2fe;">${Number(totalRealAll.toFixed(1))}</td><td colspan="8" style="background:#e0f2fe;"></td></tr>`;

                sHtml += `<tr class="sticky-summary-row sticky-summary-last" style="background:#f1f5f9; font-weight:800;">
                    <th class="sticky-col-2 border-thick-right" style="background:#f1f5f9 !important; text-align:center; color:#c2410c;">早</th>
                    ${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const thickCls = getDayBorderClass(d);
                    sHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:900; color:#c2410c; text-align:center;">${allFloorsEarly[d]}</td>`;
                }
                sHtml += `<td style="font-weight:900; color:#c2410c; text-align:center;">${totalEarlyAll}</td><td colspan="8"></td></tr>`;
                return sHtml;
            };

            const buildStBody = (includePrev7) => {
                let bHtml = '';
                const prevPad = includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7"></td>' : '';

                floorDataList.forEach(({ fl, flStaffIndices, dWork, dReal, dEarly }) => {
                    const totalRowsInFloor = flStaffIndices.length + 3;
                    flStaffIndices.forEach((s, idxInFl) => {
                        const staff = staffList[s];
                        const staffStat = (stats && stats.staffStats && stats.staffStats[s]) || { workDays:0, offDays:0, paidDays:0, refDays:0, early:0, late:0, eve:0, h8:0 };
                        const zebraCls = (idxInFl % 2 === 1) ? 'staff-zebra-even' : '';
                        bHtml += `<tr class="${zebraCls}">`;
                        if (idxInFl === 0) {
                            bHtml += `<td class="sticky-col-1 border-thick-right" rowspan="${totalRowsInFloor}" style="background:${fl.headerBg}; color:${fl.color}; font-weight:800; font-size:0.95rem; text-align:center; vertical-align:middle; border-bottom: 3.5px solid #1e293b !important;">${fl.label}</td>`;
                        }
                        bHtml += `<td class="sticky-col-2 border-thick-right" style="text-align:left; padding-left:8px; font-weight:700;">${escapeHtmlText(staff.name)}</td>`;
                        if (includePrev7) bHtml += renderPrev7Cells(staff);

                        for (let d = 0; d < NUM_DAYS; d++) {
                            const cell = (grid && grid[s] && grid[s][d]) ? grid[s][d] : { symbol: '' };
                            const displaySym = cell.symbol ? cell.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                            const isRef = isRefreshHolidaySymbol(displaySym) || isRefreshHolidaySymbol(cell.symbol);
                            const isFixedCell = cell.isFixed && !isRef;
                            const cls = isFixedCell ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                            const thickCls = getDayBorderClass(d);
                            const titleText = cell.isFixed ? '🔒 事前固定希望枠（赤字・太字保持）' : 'システム自動配置';
                            let specialCls = '';
                            if (displaySym === '早' || displaySym === 'ハヤ') specialCls = ' cell-special-early';
                            else if (displaySym === '遅') specialCls = ' cell-special-late';
                            else if (displaySym === 'E') specialCls = ' cell-special-eve';
                            else if (displaySym === '8時') specialCls = ' cell-special-h8';
                            bHtml += `<td class="${cls} ${thickCls}${specialCls}" data-sym="${displaySym}" data-s="${s}" data-d="${d}" title="${titleText}">${displaySym}</td>`;
                        }

                        bHtml += `
                            <td class="stat-cell" data-s="${s}" data-stat="work" style="font-weight:700; color:#1e293b; background:transparent;">${staffStat.workDays}</td>
                            <td class="stat-cell ${(!staff.isUnused && !staff.isLongLeave && staffStat.offDays !== 8) ? 'holiday-alert-cell' : ''}" data-s="${s}" data-stat="off" title="${staff.isLongLeave ? '休暇（育休・産休・傷病休暇）' : (staffStat.offDays !== 8 ? '公休が8日ではありません（現在:' + staffStat.offDays + '日）' : '公休8日')}" style="font-weight:700; color:#1e293b;">${staffStat.offDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="paid" style="font-weight:800; color:#1e293b; background:transparent;">${staffStat.paidDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="ref" style="font-weight:600; color:#1e293b; background:transparent;">${staffStat.refDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="early" style="font-weight:600; color:#c2410c; background:transparent;">${staffStat.early}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="late" style="color:#94a3b8; background:transparent;">-</td>
                            <td class="stat-cell" data-s="${s}" data-stat="eve" style="color:#94a3b8; background:transparent;">-</td>
                            <td class="stat-cell" data-s="${s}" data-stat="h8" style="color:#94a3b8; background:transparent;">-</td>
                            <td class="remarks-cell" style="min-width:${outputRemarksWidth}px; width:${outputRemarksWidth}px; max-width:none; text-align:left; font-size:0.8rem; color:#475569; padding:2px 8px; white-space:nowrap; background:transparent;">${escapeHtmlText(staff.remarks || '')}</td>
                        </tr>`;
                    });

                    // ★ 直下に各階の集計3行（出勤人数・実数・早）
                    const sumWork = dWork.reduce((a, b) => a + b, 0);
                    const sumReal = dReal.reduce((a, b) => a + b, 0);
                    const sumEarly = dEarly.reduce((a, b) => a + b, 0);
                    const noStaffCol1 = (flStaffIndices.length === 0)
                        ? `<td class="sticky-col-1 border-thick-right" rowspan="3" style="background:${fl.headerBg}; color:${fl.color}; font-weight:800; text-align:center; vertical-align:middle; border-bottom: 3.5px solid #1e293b !important;">${fl.label}</td>`
                        : '';

                    bHtml += `<tr class="section-subtotal-first" style="background:${fl.bg}; font-weight:bold;">
                        ${noStaffCol1}
                        <th class="sticky-col-2 border-thick-right" style="background:${fl.bg}; text-align:center; color:#1e293b; padding:3px 6px;">${fl.label} 出勤人数</th>
                        ${prevPad}`;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const thickCls = getDayBorderClass(d);
                        bHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#1e293b; text-align:center; background:${fl.bg};">${dWork[d]}</td>`;
                    }
                    bHtml += `<td style="font-weight:700; color:#1e293b; text-align:center; background:${fl.bg};">${sumWork}</td><td colspan="8" style="background:${fl.bg};"></td></tr>`;

                    bHtml += `<tr style="background:${fl.bg}; font-weight:bold;">
                        <th class="sticky-col-2 border-thick-right" style="background:${fl.bg}; text-align:center; color:#0369a1; padding:3px 6px;">${fl.label} 実数</th>
                        ${prevPad}`;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const thickCls = getDayBorderClass(d);
                        bHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#0369a1; text-align:center; background:${fl.bg};">${Number(dReal[d].toFixed(1))}</td>`;
                    }
                    bHtml += `<td style="font-weight:700; color:#0369a1; text-align:center; background:${fl.bg};">${Number(sumReal.toFixed(1))}</td><td colspan="8" style="background:${fl.bg};"></td></tr>`;

                    bHtml += `<tr class="st-floor-last-row" style="background:${fl.bg}; font-weight:bold; border-bottom: 3.5px solid #1e293b !important;">
                        <th class="sticky-col-2 border-thick-right" style="background:${fl.bg}; border-bottom: 3.5px solid #1e293b !important; text-align:center; color:#c2410c; padding:3px 6px;">${fl.label} 早</th>
                        ${includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7" style="border-bottom: 3.5px solid #1e293b !important;"></td>' : ''}`;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const thickCls = getDayBorderClass(d);
                        bHtml += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#c2410c; text-align:center; background:${fl.bg}; border-bottom: 3.5px solid #1e293b !important;">${dEarly[d]}</td>`;
                    }
                    bHtml += `<td style="font-weight:700; color:#c2410c; text-align:center; background:${fl.bg}; border-bottom: 3.5px solid #1e293b !important;">${sumEarly}</td><td colspan="8" style="background:${fl.bg}; border-bottom: 3.5px solid #1e293b !important;"></td></tr>`;
                });

                const unassignedStaffIndices = validStaffIndices.filter(s => !matchedStaffSet.has(s));
                if (unassignedStaffIndices.length > 0) {
                    unassignedStaffIndices.forEach((s, idxInFl) => {
                        const staff = staffList[s];
                        const staffStat = (stats && stats.staffStats && stats.staffStats[s]) || { workDays:0, offDays:0, paidDays:0, refDays:0, early:0, late:0, eve:0, h8:0 };
                        bHtml += `<tr>`;
                        if (idxInFl === 0) {
                            bHtml += `<td class="sticky-col-1 border-thick-right" rowspan="${unassignedStaffIndices.length}" style="background:#fef2f2; color:#b91c1c; font-weight:800; font-size:0.95rem; text-align:center; vertical-align:middle;">未設定</td>`;
                        }
                        bHtml += `<td class="sticky-col-2 border-thick-right" style="text-align:left; padding-left:8px; font-weight:700;">${escapeHtmlText(staff.name)}</td>`;
                        if (includePrev7) bHtml += renderPrev7Cells(staff);
                        for (let d = 0; d < NUM_DAYS; d++) {
                            const cell = (grid && grid[s] && grid[s][d]) ? grid[s][d] : { symbol: '' };
                            const displaySym = cell.symbol ? cell.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                            const isRef = isRefreshHolidaySymbol(displaySym) || isRefreshHolidaySymbol(cell.symbol);
                            const isFixedCell = cell.isFixed && !isRef;
                            const cls = isFixedCell ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                            const thickCls = getDayBorderClass(d);
                            let specialCls = '';
                            if (displaySym === '早') specialCls = ' cell-special-early';
                            else if (displaySym === '遅') specialCls = ' cell-special-late';
                            else if (displaySym === 'E') specialCls = ' cell-special-eve';
                            else if (displaySym === '8時') specialCls = ' cell-special-h8';
                            bHtml += `<td class="${cls} ${thickCls}${specialCls}" data-sym="${displaySym}" data-s="${s}" data-d="${d}">${displaySym}</td>`;
                        }
                        bHtml += `
                            <td class="stat-cell" data-s="${s}" data-stat="work">${staffStat.workDays}</td>
                            <td class="stat-cell ${(!staff.isUnused && !staff.isLongLeave && staffStat.offDays !== 8) ? 'holiday-alert-cell' : ''}" data-s="${s}" data-stat="off">${staffStat.offDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="paid">${staffStat.paidDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="ref">${staffStat.refDays}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="early">${staffStat.early}</td>
                            <td class="stat-cell" data-s="${s}" data-stat="late">-</td>
                            <td class="stat-cell" data-s="${s}" data-stat="eve">-</td>
                            <td class="stat-cell" data-s="${s}" data-stat="h8">-</td>
                            <td class="remarks-cell" style="min-width:${outputRemarksWidth}px; width:${outputRemarksWidth}px; max-width:none; text-align:left; font-size:0.8rem; color:#475569; padding:2px 8px; white-space:nowrap;">${escapeHtmlText(staff.remarks || '')}</td>
                        </tr>`;
                    });
                }
                return bHtml;
            };

            thead.innerHTML = buildStSummaryRows(true) + buildHeaderBase(true);
            tbody.innerHTML = buildStBody(true);
            tfoot.innerHTML = '';

            if (checkThead && checkTbody && checkTfoot) {
                checkThead.innerHTML = buildStSummaryRows(false) + buildHeaderBase(false);
                checkTbody.innerHTML = buildStBody(false);
                checkTfoot.innerHTML = '';
            }

            attachOutputTableEvents();
            return;
        }

        // =========================================================================
        // =========================================================================
        // ★ 生活期テーブル専用描画 (ver.38.1):
        //   ・上部固定(thead): 全体集計（訪問出勤・訪問実数・通所出勤・通所実数・訪問8時）→ その下に日付ヘッダー
        //   ・本体(tbody): 管理勤務→管理集計 → 訪問勤務→訪問集計(人数・実数・8時) → 通所勤務(PT→OT→ST→ハ3/4→Cl2)→通所集計 → クラーク(Cl1)勤務→クラーク集計
        //   ・各勤務と直下集計の境目は二重線（section-subtotal-first）
        // =========================================================================
        if (isLife) {
            const lifeDates = term.dates || [];
            const calcLifeCellAmt = (st, sIdx, d) => {
                const cell = (currentGrid && currentGrid[sIdx]) ? currentGrid[sIdx][d] : null;
                const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                let workAmt = 0;
                if (sym === '○' || sym === '〇' || sym === '◯' || sym === '早' || sym === '遅' || sym === 'E' || sym === '8時' || sym === 'ハヤ' || sym === 'オソ' || sym === 'イブ') {
                    workAmt = 1.0;
                } else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') {
                    workAmt = 0.5;
                }
                const isHa12 = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
                const isHa34 = (st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
                const factor = st.isZeroCount ? 0 : ((st.isHalf || isHa12 || isHa34) ? 0.5 : 1.0);
                return { sym, workAmt, realAmt: workAmt * factor, isH8: sym === '8時' };
            };

            const jobOrderOf = (st) => {
                const jt = (st.jobTitle || '').toUpperCase();
                if (jt === 'PT') return 0;
                if (jt === 'OT') return 1;
                if (jt === 'ST') return 2;
                if (st.lifeSection === '通所') return 3;
                if (st.haSection) return 4;
                if (st.lifeSection === 'Cl2') return 5;
                return 6;
            };

            // セクション分類
            const lifeGroups = [
                { key: 'kanri', label: '管理', bg: '#f5f3ff', color: '#6d28d9', showH8: false, indices: [] },
                { key: 'houmon', label: '訪問', bg: '#f0f9ff', color: '#0369a1', showH8: true, indices: [] },
                { key: 'tsusho', label: '通所', bg: '#fffbeb', color: '#b45309', showH8: false, indices: [] },
                { key: 'cl1', label: 'クラーク', bg: '#f1f5f9', color: '#334155', showH8: false, indices: [] }
            ];
            const lifeOtherIndices = [];

            validStaffIndices.forEach(s => {
                const st = staffList[s];
                const sec = st.lifeSection || '';
                const isHa12 = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
                const isHa34 = (st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
                if (sec === '管理') lifeGroups[0].indices.push(s);
                else if (sec === '訪問' || isHa12) lifeGroups[1].indices.push(s);
                else if (sec === '通所' || sec === 'Cl2' || isHa34) lifeGroups[2].indices.push(s);
                else if (sec === 'Cl1') lifeGroups[3].indices.push(s);
                else lifeOtherIndices.push(s);
            });

            // 訪問・通所は PT → OT → ST → その他（ハ・Cl2）順に並べる
            lifeGroups[1].indices.sort((a, b) => jobOrderOf(staffList[a]) - jobOrderOf(staffList[b]) || a - b);
            lifeGroups[2].indices.sort((a, b) => jobOrderOf(staffList[a]) - jobOrderOf(staffList[b]) || a - b);

            // 各グループの日別集計を算出
            const calcGroupStats = (indices) => {
                const workArr = new Array(NUM_DAYS).fill(0);
                const realArr = new Array(NUM_DAYS).fill(0);
                const h8Arr = new Array(NUM_DAYS).fill(0);
                for (let d = 0; d < NUM_DAYS; d++) {
                    indices.forEach(sIdx => {
                        const st = staffList[sIdx];
                        if (!st || st.isUnused) return;
                        const a = calcLifeCellAmt(st, sIdx, d);
                        if (a.isH8) h8Arr[d]++;
                        workArr[d] += a.workAmt;
                        realArr[d] += a.realAmt;
                    });
                }
                return { workArr, realArr, h8Arr };
            };

            const kanriStats = calcGroupStats(lifeGroups[0].indices);
            const houmonStats = calcGroupStats(lifeGroups[1].indices);
            const tsushoStats = calcGroupStats(lifeGroups[2].indices);
            const cl1Stats = calcGroupStats(lifeGroups[3].indices);

            // ★ ver.40.8: 生活期（訪問・通所）のプラス補正を上部集計の実数合計にも反映し、④集計データと100%完全一致させる
            for (let d = 0; d < NUM_DAYS; d++) {
                const vo = (Array.isArray(lifeVisitOffsets) && lifeVisitOffsets[d]) ? Number(lifeVisitOffsets[d]) : 0;
                const to = (Array.isArray(lifeDaycareOffsets) && lifeDaycareOffsets[d]) ? Number(lifeDaycareOffsets[d]) : 0;
                if (vo > 0) houmonStats.realArr[d] = Math.max(0, houmonStats.realArr[d] - vo);
                if (to > 0) tsushoStats.realArr[d] = Math.max(0, tsushoStats.realArr[d] - to);
            }
            const groupStatsMap = { kanri: kanriStats, houmon: houmonStats, tsusho: tsushoStats, cl1: cl1Stats };

            const buildLifeSummaryRows = (includePrev7) => {
                const prevPad = includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7"></td>' : '';
                const vWorkSum = Number(houmonStats.workArr.reduce((a, b) => a + b, 0).toFixed(1));
                const vRealSum = Number(houmonStats.realArr.reduce((a, b) => a + b, 0).toFixed(1));
                const tWorkSum = Number(tsushoStats.workArr.reduce((a, b) => a + b, 0).toFixed(1));
                const tRealSum = Number(tsushoStats.realArr.reduce((a, b) => a + b, 0).toFixed(1));
                const h8Sum = houmonStats.h8Arr.reduce((a, b) => a + b, 0);

                let lf = `<tr class="sticky-summary-row" style="background:#f0f9ff; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#e0f2fe !important; color:#0369a1;">訪問出勤人数合計</th>${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) lf += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#0369a1; background:#f0f9ff;">${Number(houmonStats.workArr[d].toFixed(1))}</td>`;
                lf += `<td style="font-weight:700; color:#0369a1; background:#f0f9ff;">${vWorkSum}</td><td colspan="8" style="color:#94a3b8; background:#f0f9ff;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row" style="background:#f0f9ff; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#e0f2fe !important; color:#0284c7;">訪問実数合計</th>${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) lf += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#0284c7; background:#f0f9ff;">${Number(houmonStats.realArr[d].toFixed(1))}</td>`;
                lf += `<td style="font-weight:700; color:#0284c7; background:#f0f9ff;">${vRealSum}</td><td colspan="8" style="color:#94a3b8; background:#f0f9ff;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row weekly-real-sum-row" style="background:#e0f2fe; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#bae6fd !important; color:#0369a1;">週間実数合計</th>${prevPad}${buildWeeklyRealSumCellsHtml(houmonStats.realArr, lifeDates, NUM_DAYS, { bg: '#e0f2fe', color: '#0369a1' })}<td style="font-weight:800; color:#0369a1; background:#e0f2fe;">${vRealSum}</td><td colspan="8" style="color:#94a3b8; background:#e0f2fe;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row" style="background:#fffbeb; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#fef3c7 !important; color:#b45309;">通所出勤人数合計</th>${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) lf += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#b45309; background:#fffbeb;">${Number(tsushoStats.workArr[d].toFixed(1))}</td>`;
                lf += `<td style="font-weight:700; color:#b45309; background:#fffbeb;">${tWorkSum}</td><td colspan="8" style="color:#94a3b8; background:#fffbeb;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row" style="background:#fffbeb; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#fef3c7 !important; color:#d97706;">通所実数合計</th>${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) lf += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#d97706; background:#fffbeb;">${Number(tsushoStats.realArr[d].toFixed(1))}</td>`;
                lf += `<td style="font-weight:700; color:#d97706; background:#fffbeb;">${tRealSum}</td><td colspan="8" style="color:#94a3b8; background:#fffbeb;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row weekly-real-sum-row" style="background:#fef3c7; font-weight:bold;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#fde68a !important; color:#b45309;">週間実数合計</th>${prevPad}${buildWeeklyRealSumCellsHtml(tsushoStats.realArr, lifeDates, NUM_DAYS, { bg: '#fef3c7', color: '#b45309' })}<td style="font-weight:800; color:#b45309; background:#fef3c7;">${tRealSum}</td><td colspan="8" style="color:#94a3b8; background:#fef3c7;">-</td></tr>`;

                lf += `<tr class="sticky-summary-row sticky-summary-last" style="background:#f8fafc; font-weight:600; font-size:0.82rem;"><th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155;">訪問8時</th>${prevPad}`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const di = lifeDates[d];
                    const isWeekend = di ? (di.wIdx === 5 || di.wIdx === 6) : ((d % 7 === 5) || (d % 7 === 6));
                    const h8Val = houmonStats.h8Arr[d];
                    const needH8 = isWeekend ? 0 : 1;
                    const isH8Mismatch = (h8Val !== needH8);
                    lf += `<td class="${getDayBorderClass(d)} ${isH8Mismatch ? 'conflict-highlight' : ''} col-day-fixed" data-d="${d}" data-footer-stat="h8" title="${isH8Mismatch ? `8時人数不一致（現在: ${h8Val}名 / 基準: ${needH8}名）` : `8時: ${h8Val}名`}" style="width:52px; min-width:52px; max-width:52px; color:#334155; font-weight:700;">${h8Val}</td>`;
                }
                lf += `<td style="font-weight:700; color:#334155;">${h8Sum}</td><td colspan="8" style="color:#94a3b8;">-</td></tr>`;
                return lf;
            };

            const renderLifeStaffRow = (s, runningNo, idxInSec, includePrev7) => {
                const staff = staffList[s];
                const staffStat = stats.staffStats[s];
                const zebraCls = (idxInSec % 2 === 1) ? 'staff-zebra-even' : '';
                let r = `<tr class="${zebraCls}">`;
                r += `<td class="sticky-col-1 font-mono">${runningNo}</td>`;
                r += `<td class="sticky-col-2 border-thick-right">${escapeHtmlText(staff.name)}</td>`;
                if (includePrev7) r += renderPrev7Cells(staff);

                for (let d = 0; d < NUM_DAYS; d++) {
                    const cell = grid[s][d];
                    const displaySym = cell.symbol ? cell.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                    const isRef = isRefreshHolidaySymbol(displaySym) || isRefreshHolidaySymbol(cell.symbol);
                    const isCellFixed = cell.isFixed && !isRef;
                    const cls = isCellFixed ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                    const thickCls = getDayBorderClass(d);
                    let specialCls = '';
                    if (displaySym === '早') specialCls = ' cell-special-early';
                    else if (displaySym === '遅') specialCls = ' cell-special-late';
                    else if (displaySym === 'E') specialCls = ' cell-special-eve';
                    else if (displaySym === '8時') specialCls = ' cell-special-h8';
                    const titleText = isCellFixed ? '🔒 事前固定希望枠（赤字・太字保持）' : (isRef ? '🌴 自動配分リフ（通常編集自由）' : 'システム自動配置');
                    r += `<td class="${cls} ${thickCls}${specialCls}" data-sym="${displaySym}" data-s="${s}" data-d="${d}" title="${titleText}">${displaySym}</td>`;
                }
                r += `
                    <td class="stat-cell" data-s="${s}" data-stat="work" style="font-weight:700; color:#1e293b; background:transparent;">${staffStat.workDays}</td>
                    <td class="stat-cell ${(!staff.isUnused && !staff.isLongLeave && staffStat.offDays !== 8) ? 'holiday-alert-cell' : ''}" data-s="${s}" data-stat="off" title="${staff.isLongLeave ? '休暇（育休・産休・傷病休暇）' : (staffStat.offDays !== 8 ? '公休が8日ではありません（現在:' + staffStat.offDays + '日）' : '公休8日')}" style="font-weight:700; color:#1e293b;">${staffStat.offDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="paid" style="font-weight:800; color:#1e293b; background:transparent;">${staffStat.paidDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="ref" style="font-weight:600; color:#1e293b; background:transparent;">${staffStat.refDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="early" style="font-weight:600; color:#334155; background:transparent;">${staffStat.early}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="late" style="font-weight:600; color:#334155; background:transparent;">${staffStat.late}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="eve" style="font-weight:600; color:#334155; background:transparent;">${staffStat.eve}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="h8" style="font-weight:600; color:#334155; background:transparent;">${staffStat.h8}</td>
                    <td class="remarks-cell" style="min-width:${outputRemarksWidth}px; width:${outputRemarksWidth}px; max-width:none; text-align:left; font-size:0.8rem; color:#475569; padding:2px 8px; white-space:nowrap; background:transparent;">${escapeHtmlText(staff.remarks || '')}</td>
                </tr>`;
                return r;
            };

            const buildLifeBody = (includePrev7) => {
                const prevPad = includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7"></td>' : '';
                let bHtml = '';
                let runningNo = 1;

                lifeGroups.forEach(grp => {
                    if (grp.indices.length === 0) return;
                    grp.indices.forEach((s, idxInSec) => {
                        bHtml += renderLifeStaffRow(s, runningNo++, idxInSec, includePrev7);
                    });

                    // 直下集計（勤務と集計の境目は二重線）
                    const gs = groupStatsMap[grp.key];
                    const wSum = Number(gs.workArr.reduce((a, b) => a + b, 0).toFixed(1));
                    const rSum = Number(gs.realArr.reduce((a, b) => a + b, 0).toFixed(1));
                    const h8Sum = gs.h8Arr.reduce((a, b) => a + b, 0);

                    bHtml += `<tr class="section-subtotal-first" style="background:${grp.bg}; font-weight:800;">
                        <th class="sticky-col-1 border-thick-right" colspan="2" style="background:${grp.bg} !important; color:${grp.color}; text-align:center;">${grp.label} 出勤人数</th>${prevPad}`;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        bHtml += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:${grp.color}; background:${grp.bg};">${Number(gs.workArr[d].toFixed(1))}</td>`;
                    }
                    bHtml += `<td style="font-weight:800; color:${grp.color}; background:${grp.bg};">${wSum}</td><td colspan="8" style="color:#94a3b8; background:${grp.bg};">-</td></tr>`;

                    const realLastCls = grp.showH8 ? '' : 'section-subtotal-row';
                    bHtml += `<tr class="${realLastCls}" style="background:${grp.bg}; font-weight:800;">
                        <th class="sticky-col-1 border-thick-right" colspan="2" style="background:${grp.bg} !important; color:${grp.color}; text-align:center;">${grp.label} 実数</th>${prevPad}`;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        bHtml += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:${grp.color}; background:${grp.bg};">${Number(gs.realArr[d].toFixed(1))}</td>`;
                    }
                    bHtml += `<td style="font-weight:800; color:${grp.color}; background:${grp.bg};">${rSum}</td><td colspan="8" style="color:#94a3b8; background:${grp.bg};">-</td></tr>`;

                    if (grp.showH8) {
                        bHtml += `<tr class="section-subtotal-row" style="background:#f8fafc; font-weight:800;">
                            <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155; text-align:center;">${grp.label} 8時</th>${prevPad}`;
                        for (let d = 0; d < NUM_DAYS; d++) {
                            const di = lifeDates[d];
                            const isWeekend = di ? (di.wIdx === 5 || di.wIdx === 6) : ((d % 7 === 5) || (d % 7 === 6));
                            const h8Val = gs.h8Arr[d];
                            const needH8 = isWeekend ? 0 : 1;
                            const isH8Mismatch = (h8Val !== needH8);
                            bHtml += `<td class="${getDayBorderClass(d)} ${isH8Mismatch ? 'conflict-highlight' : ''} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#334155;">${h8Val}</td>`;
                        }
                        bHtml += `<td style="font-weight:800; color:#334155;">${h8Sum}</td><td colspan="8" style="color:#94a3b8;">-</td></tr>`;
                    }
                });

                if (lifeOtherIndices.length > 0) {
                    lifeOtherIndices.forEach((s, idxInSec) => {
                        bHtml += renderLifeStaffRow(s, runningNo++, idxInSec, includePrev7);
                    });
                }
                return bHtml;
            };

            thead.innerHTML = buildLifeSummaryRows(true) + buildHeaderBase(true);
            tbody.innerHTML = buildLifeBody(true);
            tfoot.innerHTML = '';
            if (checkThead && checkTbody && checkTfoot) {
                checkThead.innerHTML = buildLifeSummaryRows(false) + buildHeaderBase(false);
                checkTbody.innerHTML = buildLifeBody(false);
                checkTfoot.innerHTML = '';
            }
            attachOutputTableEvents();
            return;
        }

        // =========================================================================
        // ★ 一般病棟（1階〜3階・南）専用描画 (ver.38.0):
        //   ・上部固定(thead): 出勤人数合計 / 実数合計 / 早 / 遅 / E / 8時
        //   ・本体(tbody): PT A→PT A実数 → PT B→PT B実数 → OT A→OT A実数 → OT B→OT B実数 → ST→ST実数 → ﾊｰﾌﾏﾝ→ﾊｰﾌﾏﾝ実数
        // =========================================================================
        const isSouthSec = (currentFloor === '南' || appConfig.deptId === 'south');
        const poSectionOrder = isSouthSec
            ? [
                { name: 'PT 2', aliases: ['PT 2', 'PT A'], label: 'PT 2 実数', color: '#ea580c', bg: '#fff7ed' },
                { name: 'PT 3', aliases: ['PT 3', 'PT B'], label: 'PT 3 実数', color: '#1d4ed8', bg: '#eff6ff' },
                { name: 'OT 2', aliases: ['OT 2', 'OT A'], label: 'OT 2 実数', color: '#ea580c', bg: '#fff7ed' },
                { name: 'OT 3', aliases: ['OT 3', 'OT B'], label: 'OT 3 実数', color: '#1d4ed8', bg: '#eff6ff' }
            ]
            : [
                { name: 'PT A', aliases: ['PT A'], label: 'PT A 実数', color: '#ea580c', bg: '#fff7ed' },
                { name: 'PT B', aliases: ['PT B'], label: 'PT B 実数', color: '#1d4ed8', bg: '#eff6ff' },
                { name: 'OT A', aliases: ['OT A'], label: 'OT A 実数', color: '#ea580c', bg: '#fff7ed' },
                { name: 'OT B', aliases: ['OT B'], label: 'OT B 実数', color: '#1d4ed8', bg: '#eff6ff' }
            ];

        const secList = [
            ...poSectionOrder.map(s => ({ name: s.name, label: s.label, color: s.color, bg: s.bg })),
            { name: 'ST', label: 'ST 実数', color: '#ec4899', bg: '#fdf2f8' },
            { name: 'HA', label: 'ﾊｰﾌﾏﾝ実数', color: '#059669', bg: '#ecfdf5' }
        ];

        const linkedLifeWorkArr = getLinkedLifeDailyWork();
        const linkedStWorkArr = getLinkedSTDailyWork();
        const linkedStEarlyArr = getLinkedSTDailyEarly();
        const linkedStLateArr = getLinkedSTDailyLate();
        const linkedStEveArr = getLinkedSTDailyEve();

        const secDailyMap = {};
        secList.forEach(sec => {
            secDailyMap[sec.name] = new Array(NUM_DAYS).fill(0);
            for (let d = 0; d < NUM_DAYS; d++) {
                const dStat = stats.daily[d];
                let secVal = 0;
                if (sec.name === 'ST') {
                    if (dStat && dStat.sectionWork && dStat.sectionWork['ST'] !== undefined && dStat.sectionWork['ST'] > 0) {
                        secVal = dStat.sectionWork['ST'];
                    } else if (linkedStWorkArr && linkedStWorkArr[d] !== undefined) {
                        secVal = linkedStWorkArr[d];
                    }
                } else if (sec.name === 'HA') {
                    secVal = (linkedLifeWorkArr && linkedLifeWorkArr[d] !== undefined) ? linkedLifeWorkArr[d] : 0;
                } else {
                    secVal = (dStat && dStat.sectionWork && dStat.sectionWork[sec.name] !== undefined) ? dStat.sectionWork[sec.name] : 0;
                    if (secVal === 0 && dStat && dStat.sectionWork) {
                        if (sec.name === 'PT 2' && dStat.sectionWork['PT A']) secVal = dStat.sectionWork['PT A'];
                        else if (sec.name === 'PT 3' && dStat.sectionWork['PT B']) secVal = dStat.sectionWork['PT B'];
                        else if (sec.name === 'OT 2' && dStat.sectionWork['OT A']) secVal = dStat.sectionWork['OT A'];
                        else if (sec.name === 'OT 3' && dStat.sectionWork['OT B']) secVal = dStat.sectionWork['OT B'];
                    }
                }
                secDailyMap[sec.name][d] = secVal;
            }
        });

        const calculatedDailyReal = new Array(NUM_DAYS).fill(0);
        for (let d = 0; d < NUM_DAYS; d++) {
            const dStat = stats.daily[d];
            const offset = (dayOffsets && dayOffsets[d] !== undefined) ? dayOffsets[d] : ((dStat && dStat.offset) ? dStat.offset : 0);
            let secSum = 0;
            secList.forEach(sec => { secSum += secDailyMap[sec.name][d]; });
            // ★ ver.40.8: セクション未設定・係長等の「その他」実数も漏れなく合算し⑤集計データと100%一致
            if (dStat && dStat.sectionWork && dStat.sectionWork['その他']) {
                secSum += dStat.sectionWork['その他'];
            }
            const realAfterOffset = (offset > 0) ? Math.max(0, secSum - offset) : secSum;
            calculatedDailyReal[d] = Number(realAfterOffset.toFixed(2));
        }
        const totalRealSum = calculatedDailyReal.reduce((sum, v) => sum + v, 0);

        const dailyEarlyVals = [], dailyLateVals = [], dailyEveVals = [], dailyH8Vals = [];
        for (let d = 0; d < NUM_DAYS; d++) {
            const dStat = stats.daily[d];
            let poEarly = 0, poLate = 0, poEve = 0;
            if (currentGrid && Array.isArray(currentGrid)) {
                currentGrid.forEach((row, sIdx) => {
                    if (staffList[sIdx] && staffList[sIdx].isUnused) return;
                    const c = row[d];
                    const sym = (c && typeof c === 'object') ? (c.symbol || c) : c;
                    if (sym === '早') poEarly++;
                    if (sym === '遅') poLate++;
                    if (sym === 'E') poEve++;
                });
            } else {
                poEarly = dStat.early; poLate = dStat.late; poEve = dStat.eve;
            }
            const stE = (linkedStEarlyArr && linkedStEarlyArr[d] !== undefined) ? linkedStEarlyArr[d] : 0;
            const stL = (linkedStLateArr && linkedStLateArr[d] !== undefined) ? linkedStLateArr[d] : 0;
            const stV = (linkedStEveArr && linkedStEveArr[d] !== undefined) ? linkedStEveArr[d] : 0;
            dailyEarlyVals.push(poEarly + stE);
            dailyLateVals.push(poLate + stL);
            dailyEveVals.push(poEve + stV);
            dailyH8Vals.push(dStat.h8);
        }

        const buildFloorSummaryRows = (includePrev7) => {
            const prevPad = includePrev7 ? '<td class="prev-col-cell border-thick-right" colspan="7" style="background:#f8fafc;"></td>' : '';
            let sHtml = '';

            const combinedDailyWorkSum = Number((stats.daily.reduce((acc, d) => acc + (d.totalWork || 0), 0)).toFixed(1));
            const combinedEarlySum = dailyEarlyVals.reduce((acc, v) => acc + (v || 0), 0);
            const combinedLateSum = dailyLateVals.reduce((acc, v) => acc + (v || 0), 0);
            const combinedEveSum = dailyEveVals.reduce((acc, v) => acc + (v || 0), 0);
            const combinedH8Sum = dailyH8Vals.reduce((acc, v) => acc + (v || 0), 0);
            sHtml += `<tr class="sticky-summary-row" style="background:#f8fafc; font-weight:bold;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#e2e8f0 !important; color:#0f172a;">出勤人数合計</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                sHtml += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#1e293b; text-align:center;">${stats.daily[d].totalWork}</td>`;
            }
            sHtml += `<td style="font-weight:700; color:#1e293b; text-align:center;">${combinedDailyWorkSum}</td>
                <td style="font-weight:700; color:#1e293b; text-align:center;">${totalOffSum}</td>
                <td style="font-weight:800; color:#1e293b; text-align:center;">${totalPaidSum}</td>
                <td style="font-weight:600; color:#1e293b; text-align:center;">${totalRefSum}</td>
                <td style="font-weight:600; color:#334155; text-align:center;">${combinedEarlySum}</td>
                <td style="font-weight:600; color:#334155; text-align:center;">${combinedLateSum}</td>
                <td style="font-weight:600; color:#334155; text-align:center;">${combinedEveSum}</td>
                <td style="font-weight:600; color:#334155; text-align:center;">${combinedH8Sum}</td>
                <td></td></tr>`;

            sHtml += `<tr class="sticky-summary-row" style="background:#f8fafc; font-weight:bold;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#e2e8f0 !important; color:#0369a1;">実数合計</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                sHtml += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; font-weight:800; color:#0369a1; text-align:center;">${calculatedDailyReal[d]}</td>`;
            }
            sHtml += `<td style="font-weight:700; color:#0369a1; text-align:center;">${Number(totalRealSum.toFixed(1))}</td><td colspan="8" style="color:#94a3b8;">-</td></tr>`;

            sHtml += `<tr class="sticky-summary-row weekly-real-sum-row" style="background:#e0f2fe; font-weight:bold;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#bae6fd !important; color:#0369a1;">週間実数合計</th>${prevPad}${buildWeeklyRealSumCellsHtml(calculatedDailyReal, term.dates, NUM_DAYS, { bg: '#e0f2fe', color: '#0369a1' })}
                <td style="font-weight:800; color:#0369a1; text-align:center; background:#e0f2fe;">${Number(totalRealSum.toFixed(1))}</td><td colspan="8" style="color:#94a3b8; background:#e0f2fe;">-</td></tr>`;

            const needEarly = isSouth ? 2 : 3;
            sHtml += `<tr class="sticky-summary-row" style="background:#f8fafc; font-weight:600;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155;">早</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const v = dailyEarlyVals[d];
                const mis = (v !== needEarly);
                sHtml += `<td class="${getDayBorderClass(d)} ${mis ? 'conflict-highlight' : ''} col-day-fixed" data-d="${d}" data-footer-stat="early" title="${mis ? `早番人数不一致（現在: ${v}名 / 基準: ${needEarly}名）` : `早番: ${v}名`}" style="width:52px; min-width:52px; max-width:52px; color:#334155; font-weight:700; text-align:center;">${v}</td>`;
            }
            sHtml += `<td colspan="9" style="color:#94a3b8;">-</td></tr>`;

            const needLate = isSouth ? 2 : 1;
            sHtml += `<tr class="sticky-summary-row" style="background:#f8fafc; font-weight:600;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155;">遅</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const v = dailyLateVals[d];
                const mis = (v !== needLate);
                sHtml += `<td class="${getDayBorderClass(d)} ${mis ? 'conflict-highlight' : ''} col-day-fixed" data-d="${d}" data-footer-stat="late" title="${mis ? `遅番人数不一致（現在: ${v}名 / 基準: ${needLate}名）` : `遅番: ${v}名`}" style="width:52px; min-width:52px; max-width:52px; color:#334155; font-weight:700; text-align:center;">${v}</td>`;
            }
            sHtml += `<td colspan="9" style="color:#94a3b8;">-</td></tr>`;

            const needEve = 2;
            sHtml += `<tr class="sticky-summary-row" style="background:#f8fafc; font-weight:600;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155;">E</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const v = dailyEveVals[d];
                const mis = (v !== needEve);
                sHtml += `<td class="${getDayBorderClass(d)} ${mis ? 'conflict-highlight' : ''} col-day-fixed" data-d="${d}" data-footer-stat="eve" title="${mis ? `イブニング人数不一致（現在: ${v}名 / 基準: ${needEve}名）` : `イブニング: ${v}名`}" style="width:52px; min-width:52px; max-width:52px; color:#334155; font-weight:700; text-align:center;">${v}</td>`;
            }
            sHtml += `<td colspan="9" style="color:#94a3b8;">-</td></tr>`;

            sHtml += `<tr class="sticky-summary-row sticky-summary-last" style="background:#f8fafc; font-weight:600;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:#f1f5f9 !important; color:#334155;">8時</th>${prevPad}`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const v = dailyH8Vals[d];
                const mis = (v !== 1);
                sHtml += `<td class="${getDayBorderClass(d)} ${mis ? 'conflict-highlight' : ''} col-day-fixed" data-d="${d}" data-footer-stat="h8" title="${mis ? `8時人数不一致（現在: ${v}名 / 基準: 1名）` : `8時: ${v}名`}" style="width:52px; min-width:52px; max-width:52px; color:#334155; font-weight:700; text-align:center;">${v}</td>`;
            }
            sHtml += `<td colspan="9" style="color:#94a3b8;">-</td></tr>`;

            return sHtml;
        };

        const renderSectionSubtotalRow = (secObj, includePrev7) => {
            const prevPad = includePrev7 ? `<td class="prev-col-cell border-thick-right" colspan="7" style="background:${secObj.bg} !important;"></td>` : '';
            let rowH = `<tr class="section-subtotal-row section-subtotal-first" style="background:${secObj.bg}; font-weight:800; font-size:0.82rem;">
                <th class="sticky-col-1 border-thick-right" colspan="2" style="background:${secObj.bg} !important; color:${secObj.color}; text-align:center;">${secObj.label}</th>${prevPad}`;
            let secTotalSum = 0;
            for (let d = 0; d < NUM_DAYS; d++) {
                const secVal = secDailyMap[secObj.name][d] || 0;
                secTotalSum += secVal;
                const displayVal = secVal > 0 ? (secVal % 1 === 0 ? secVal : secVal.toFixed(1)) : '0';
                rowH += `<td class="${getDayBorderClass(d)} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; color:${secObj.color}; font-weight:800; text-align:center; background:${secObj.bg} !important;">${displayVal}</td>`;
            }
            const displayTotal = secTotalSum % 1 === 0 ? secTotalSum : secTotalSum.toFixed(1);
            rowH += `<td style="font-weight:800; color:${secObj.color}; text-align:center; background:${secObj.bg} !important;">${displayTotal}</td><td colspan="8" style="color:#94a3b8; background:${secObj.bg} !important;">-</td></tr>`;
            return rowH;
        };

        const buildFloorBody = (includePrev7) => {
            let bHtml = '';
            let runningNo = 1;
            const groupedMatched = new Set();

            const renderPoStaffRow = (s, idxInSec) => {
                const staff = staffList[s];
                const staffStat = stats.staffStats[s];
                const zebraCls = (idxInSec % 2 === 1) ? 'staff-zebra-even' : '';
                let r = `<tr class="${zebraCls}">`;
                r += `<td class="sticky-col-1 font-mono">${runningNo++}</td>`;
                r += `<td class="sticky-col-2 border-thick-right">${escapeHtmlText(staff.name)}</td>`;
                if (includePrev7) r += renderPrev7Cells(staff);

                for (let d = 0; d < NUM_DAYS; d++) {
                    const cell = grid[s][d];
                    const displaySym = cell.symbol ? cell.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                    const isRef = isRefreshHolidaySymbol(displaySym) || isRefreshHolidaySymbol(cell.symbol);
                    const isCellFixed = cell.isFixed && !isRef;
                    const cls = isCellFixed ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                    const thickCls = getDayBorderClass(d);
                    let specialCls = '';
                    if (displaySym === '早') specialCls = ' cell-special-early';
                    else if (displaySym === '遅') specialCls = ' cell-special-late';
                    else if (displaySym === 'E') specialCls = ' cell-special-eve';
                    else if (displaySym === '8時') specialCls = ' cell-special-h8';
                    const titleText = isCellFixed ? '🔒 事前固定希望枠（赤字・太字保持）' : (isRef ? '🌴 自動配分リフ（通常編集自由）' : 'システム自動配置');
                    r += `<td class="${cls} ${thickCls}${specialCls}" data-sym="${displaySym}" data-s="${s}" data-d="${d}" title="${titleText}">${displaySym}</td>`;
                }

                r += `
                    <td class="stat-cell" data-s="${s}" data-stat="work" style="font-weight:700; color:#1e293b; background:transparent;">${staffStat.workDays}</td>
                    <td class="stat-cell ${(!staff.isUnused && !staff.isLongLeave && staffStat.offDays !== 8) ? 'holiday-alert-cell' : ''}" data-s="${s}" data-stat="off" title="${staff.isLongLeave ? '休暇（育休・産休・傷病休暇）' : (staffStat.offDays !== 8 ? '公休が8日ではありません（現在:' + staffStat.offDays + '日）' : '公休8日')}" style="font-weight:700; color:#1e293b;">${staffStat.offDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="paid" style="font-weight:800; color:#1e293b; background:transparent;">${staffStat.paidDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="ref" style="font-weight:600; color:#1e293b; background:transparent;">${staffStat.refDays}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="early" style="font-weight:600; color:#334155; background:transparent;">${staffStat.early}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="late" style="font-weight:600; color:#334155; background:transparent;">${staffStat.late}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="eve" style="font-weight:600; color:#334155; background:transparent;">${staffStat.eve}</td>
                    <td class="stat-cell" data-s="${s}" data-stat="h8" style="font-weight:600; color:#334155; background:transparent;">${staffStat.h8}</td>
                    <td class="remarks-cell" style="min-width:${outputRemarksWidth}px; width:${outputRemarksWidth}px; max-width:none; text-align:left; font-size:0.8rem; color:#475569; padding:2px 8px; white-space:nowrap; background:transparent;">${escapeHtmlText(staff.remarks || '')}</td>
                </tr>`;
                return r;
            };

            poSectionOrder.forEach(secDef => {
                const secStaff = validStaffIndices.filter(s => {
                    const secVal = (staffList[s].section || '').trim();
                    const hit = secDef.aliases.includes(secVal);
                    if (hit) groupedMatched.add(s);
                    return hit;
                });
                if (secStaff.length > 0) {
                    secStaff.forEach((s, idx) => { bHtml += renderPoStaffRow(s, idx); });
                    bHtml += renderSectionSubtotalRow(secDef, includePrev7);
                }
            });

            const otherStaff = validStaffIndices.filter(s => !groupedMatched.has(s));
            if (otherStaff.length > 0) {
                otherStaff.forEach((s, idx) => { bHtml += renderPoStaffRow(s, idx); });
            }

            if (currentFloor && linkedStStaffData && linkedStStaffData.staffList && linkedStStaffData.staffList.length > 0) {
                const stThemeBg = '#fff5f8';
                const stThemeHeaderBg = '#fce7f3';
                const stThemeBorder = '#db2777';
                const stThemeTextColor = '#9d174d';
                const stThemeBadgeBg = '#fbcfe8';

                bHtml += `
                    <tr style="background:${stThemeHeaderBg}; border-top: 3px solid ${stThemeBorder};">
                        <th colspan="${NUM_DAYS + (includePrev7 ? 18 : 11)}" style="text-align:left; padding:6px 12px; font-size:0.85rem; font-weight:800; color:${stThemeTextColor}; letter-spacing:0.03em;">
                            【${currentFloor} 所属 STスタッフ】
                        </th>
                    </tr>
                `;

                linkedStStaffData.staffList.forEach((st, stIdx) => {
                    const rowData = linkedStStaffData.grid[stIdx] || [];
                    let stWorkCount = 0, stOffCount = 0, stPaidCount = 0, stRefCount = 0, stEarlyCount = 0;

                    bHtml += `<tr class="st-linked-row" style="background:${stThemeBg} !important; color:#334155; opacity:0.95;">`;
                    bHtml += `<td class="sticky-col-1 font-mono" style="background:${stThemeBg} !important; color:${stThemeTextColor} !important; font-weight:800;">ST-${stIdx + 1}</td>`;
                    bHtml += `<td class="sticky-col-2 border-thick-right" style="background:${stThemeBg} !important; color:${stThemeTextColor} !important; font-weight:700; text-align:left; padding-left:8px;">
                        ${escapeHtmlText(st.name)}
                        ${st.prevName ? `<span style="font-size:0.7rem; color:#64748b;">(${escapeHtmlText(st.prevName)})</span>` : ''}
                        <span style="font-size:0.65rem; background:${stThemeBadgeBg}; color:${stThemeTextColor}; padding:1px 5px; border-radius:3px; margin-left:4px; font-weight:700;">${st.floor}</span>
                    </td>`;
                    if (includePrev7) bHtml += renderPrev7Cells(st, `background:${stThemeBg};`);

                    for (let d = 0; d < NUM_DAYS; d++) {
                        const c = rowData[d] || { symbol: '' };
                        const sym = c.symbol ? c.symbol.replace(/[◦•･◯〇●]/g, '○') : '';
                        const thickCls = getDayBorderClass(d);
                        if (sym === '休') stOffCount++;
                        else if (sym === '有' || sym === '特') stPaidCount++;
                        else if (isRefreshHolidaySymbol(sym)) stRefCount++;
                        else if (sym === '早') { stEarlyCount++; stWorkCount += 1; }
                        else if (isWorkSymbol(sym)) { stWorkCount += 1; }

                        const originalWish = (st.days && st.days[d]) ? st.days[d] : '';
                        const isRef = isRefreshHolidaySymbol(sym) || isRefreshHolidaySymbol(originalWish);
                        const isCellFixed = !isRef && !!((originalWish !== '' && originalWish === sym) || (c && c.isFixed && originalWish !== ''));
                        const cellCls = isCellFixed ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                        const cellTitle = isCellFixed ? `STスタッフ（事前固定希望）: ${escapeHtmlText(st.name)} / ${sym}` : `STスタッフ（自動配置）: ${escapeHtmlText(st.name)} / ${sym}`;
                        let specialCls = '';
                        let cellBg = stThemeBg;
                        if (sym === '早' || sym === 'ハヤ') { specialCls = ' cell-special-early'; cellBg = ''; }
                        else if (sym === '遅') { specialCls = ' cell-special-late'; cellBg = ''; }
                        else if (sym === 'E') { specialCls = ' cell-special-eve'; cellBg = ''; }
                        else if (sym === '8時') { specialCls = ' cell-special-h8'; cellBg = ''; }
                        const bgStyle = cellBg ? `background:${cellBg};` : '';
                        bHtml += `<td class="${thickCls} ${cellCls} editable-st-cell${specialCls}" data-sym="${sym}" data-is-st="1" data-st-id="${st.id}" data-st-idx="${stIdx}" data-d="${d}" style="text-align:center; font-size:0.85rem; ${bgStyle} cursor:pointer;" title="${cellTitle}">${sym}</td>`;
                    }

                    bHtml += `
                        <td style="text-align:center; font-weight:700; background:${stThemeBg}; color:#1e293b;">${stWorkCount}</td>
                        <td style="text-align:center; font-weight:700; background:${stThemeBg}; color:#1e293b;">${stOffCount}</td>
                        <td style="text-align:center; font-weight:800; background:${stThemeBg}; color:#1e293b;">${stPaidCount}</td>
                        <td style="text-align:center; font-weight:600; background:${stThemeBg}; color:#1e293b;">${stRefCount}</td>
                        <td style="text-align:center; font-weight:600; background:${stThemeBg}; color:#d97706;">${stEarlyCount}</td>
                        <td style="text-align:center; color:#94a3b8; background:${stThemeBg};">-</td>
                        <td style="text-align:center; color:#94a3b8; background:${stThemeBg};">-</td>
                        <td style="text-align:center; color:#94a3b8; background:${stThemeBg};">-</td>
                        <td style="font-size:0.78rem; color:#64748b; background:${stThemeBg}; text-align:left; padding:2px 8px; white-space:nowrap;">ST専用テーブル連携（クリックで修正可能）</td>
                    </tr>`;
                });
                bHtml += renderSectionSubtotalRow(secList.find(x => x.name === 'ST'), includePrev7);
            }

            if (currentFloor && linkedLifeStaffData && linkedLifeStaffData.staffList && linkedLifeStaffData.staffList.length > 0) {
                const haBadgeLabel = (currentFloor === '1F' ? 'ハ1' : (currentFloor === '2F' ? 'ハ2' : (currentFloor === '3F' ? 'ハ3' : 'ハ南')));
                bHtml += `
                    <tr style="background:#ecfdf5; border-top: 3px solid #10b981;">
                        <th colspan="${NUM_DAYS + (includePrev7 ? 18 : 11)}" style="text-align:left; padding:6px 12px; font-size:0.85rem; font-weight:800; color:#065f46; letter-spacing:0.03em;">
                            【${currentFloor} 応援 ハーフマン】</th>
                    </tr>
                `;

                linkedLifeStaffData.staffList.forEach((st, stIdx) => {
                    const rowData = linkedLifeStaffData.grid[stIdx] || [];
                    let haWorkCount = 0, haOffCount = 0, haPaidCount = 0, haRefCount = 0;

                    bHtml += `<tr class="life-linked-row" style="background:#f0fdf4 !important; color:#334155; opacity:0.95;">`;
                    bHtml += `<td class="sticky-col-1 font-mono" style="background:#f0fdf4 !important; color:#059669 !important; font-weight:800;">ハ-${stIdx + 1}</td>`;
                    bHtml += `<td class="sticky-col-2 border-thick-right" style="background:#f0fdf4 !important; color:#059669 !important; font-weight:700; text-align:left; padding-left:8px;">
                        ${escapeHtmlText(st.name)}
                        ${st.prevName ? `<span style="font-size:0.7rem; color:#64748b;">(${escapeHtmlText(st.prevName)})</span>` : ''}
                        <span style="font-size:0.65rem; background:#d1fae5; color:#065f46; padding:1px 5px; border-radius:3px; margin-left:4px; font-weight:700;">${st.haSection || haBadgeLabel}</span>
                    </td>`;
                    if (includePrev7) bHtml += renderPrev7Cells(st, 'background:#f0fdf4;');

                    for (let d = 0; d < NUM_DAYS; d++) {
                        const thickCls = getDayBorderClass(d);
                        const c = rowData[d] || { symbol: '' };
                        const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                        if (isWorkSymbol(sym) && sym !== '研' && sym !== '張') haWorkCount += 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') {
                            haWorkCount += 0.5;
                            if (sym.includes('休')) haOffCount += 0.5;
                            if (sym.includes('有')) haPaidCount += 0.5;
                        } else if (sym === '休') haOffCount += 1.0;
                        else if (sym === '有' || sym === '特') haPaidCount += 1.0;
                        else if (sym.includes('リフ') || sym.startsWith('上') || sym.startsWith('下')) haRefCount += 1.0;

                        const isRef = isRefreshHolidaySymbol(sym);
                        const isCellFixed = !isRef && ((c && typeof c === 'object') ? !!c.isFixed : false);
                        const cellCls = isCellFixed ? 'day-cell fixed-cell' : (isRef ? 'day-cell auto-ref-cell' : 'day-cell auto-cell');
                        const cellTitle = `ハーフマン応援（生活期連携）: ${escapeHtmlText(st.name)} / ${sym}`;
                        let specialCls = '';
                        let cellBg = '#f0fdf4';
                        if (sym === '早' || sym === 'ハヤ') { specialCls = ' cell-special-early'; cellBg = ''; }
                        else if (sym === '遅') { specialCls = ' cell-special-late'; cellBg = ''; }
                        else if (sym === 'E') { specialCls = ' cell-special-eve'; cellBg = ''; }
                        else if (sym === '8時') { specialCls = ' cell-special-h8'; cellBg = ''; }
                        const bgStyle = cellBg ? `background:${cellBg};` : '';
                        bHtml += `<td class="${thickCls} ${cellCls} editable-ha-cell${specialCls}" data-sym="${sym}" data-is-ha="1" data-ha-id="${st.id || ''}" data-ha-idx="${stIdx}" data-d="${d}" style="text-align:center; font-size:0.85rem; ${bgStyle} cursor:pointer;" title="${cellTitle}">${sym}</td>`;
                    }

                    bHtml += `
                        <td style="text-align:center; font-weight:700; background:#f0fdf4; color:#1e293b;">${haWorkCount}</td>
                        <td style="text-align:center; font-weight:700; background:#f0fdf4; color:#1e293b;">${haOffCount}</td>
                        <td style="text-align:center; font-weight:800; background:#f0fdf4; color:#1e293b;">${haPaidCount}</td>
                        <td style="text-align:center; font-weight:600; background:#f0fdf4; color:#1e293b;">${haRefCount}</td>
                        <td style="text-align:center; color:#94a3b8; background:#f0fdf4;">-</td>
                        <td style="text-align:center; color:#94a3b8; background:#f0fdf4;">-</td>
                        <td style="text-align:center; color:#94a3b8; background:#f0fdf4;">-</td>
                        <td style="text-align:center; color:#94a3b8; background:#f0fdf4;">-</td>
                        <td style="font-size:0.78rem; color:#059669; background:#f0fdf4; text-align:left; padding:2px 8px; white-space:nowrap;">生活期テーブル応援連携（実数0.5加算・クリックで修正可能）</td>
                    </tr>`;
                });
                bHtml += renderSectionSubtotalRow(secList.find(x => x.name === 'HA'), includePrev7);
            }
            return bHtml;
        };

        thead.innerHTML = buildFloorSummaryRows(true) + buildHeaderBase(true);
        tbody.innerHTML = buildFloorBody(true);
        tfoot.innerHTML = '';

        if (checkThead && checkTbody && checkTfoot) {
            checkThead.innerHTML = buildFloorSummaryRows(false) + buildHeaderBase(false);
            checkTbody.innerHTML = buildFloorBody(false);
            checkTfoot.innerHTML = '';
        }

        if (isMaster) {
            renderMasterIntegrationView();
        }

        // ★ 再描画直後に現在の網掛け（currentOutputConflicts）を完全復元（上部固定集計行含む）
        if (currentOutputConflicts && currentOutputConflicts.length > 0) {
            currentOutputConflicts.forEach(item => {
                if (item.footerStat) {
                    const footCells = document.querySelectorAll(
                        `#outputTableHead td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#checkTableHead td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#outputTableFoot td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"], ` +
                        `#checkTableFoot td[data-d="${item.dayIndex}"][data-footer-stat="${item.footerStat}"]`
                    );
                    footCells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        cell.setAttribute('data-conflict-reason', item.reason || '特殊勤務人数不整合');
                        cell.title = `⚠️ 【人数不整合】${item.reason || '必要人数と一致していません'}`;
                    });
                } else if (item.statType) {
                    const statCells = document.querySelectorAll(
                        `#outputTableBody td[data-s="${item.staffIndex}"][data-stat="${item.statType}"], ` +
                        `#checkTableBody td[data-s="${item.staffIndex}"][data-stat="${item.statType}"]`
                    );
                    statCells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        cell.setAttribute('data-conflict-reason', item.reason || '集計不整合');
                        cell.title = `⚠️ 【集計不整合】${item.reason || '集計値が基準と一致していません'}`;
                    });
                } else if (item.dayIndex !== undefined && item.staffIndex !== undefined) {
                    const cells = document.querySelectorAll(
                        `#outputTableBody td[data-s="${item.staffIndex}"][data-d="${item.dayIndex}"], ` +
                        `#checkTableBody td[data-s="${item.staffIndex}"][data-d="${item.dayIndex}"]`
                    );
                    cells.forEach(cell => {
                        cell.classList.add('conflict-highlight');
                        const newReason = item.reason || '制約が守られていません';
                        const prevReason = cell.getAttribute('data-conflict-reason') || '';
                        const mergedReason = prevReason
                            ? (prevReason.includes(newReason) ? prevReason : `${prevReason}\n${newReason}`)
                            : newReason;
                        cell.setAttribute('data-conflict-reason', mergedReason);
                        cell.title = mergedReason.split('\n').map(r => `⚠️ 【制約違反】${r}`).join('\n');
                    });
                }
            });
        }

        attachOutputTableEvents();
    }

    // =========================================================================
    // ★ マスターテーブル専用: 全フロア統合ビュー描画 (renderMasterIntegrationView)
    // 添付1準拠: 1階(ブルー), 2階(オレンジ), 3階(みどり), 南階(ラベンダー)
    // ±補正, 出勤人数合計, 実数合計, 早, 遅, E, 8時, 「！表示する」トグル
    // 展開順: PTA → PTB → OTA → OTB → ST
    // =========================================================================
    
    // =========================================================================
    // ★ ユーザー指示: ブレ最小化エンジン（マスター／フロア／ST／生活期）
    // =========================================================================

    // 公休間隔6日以内チェック用ヘルパー（労基法・ハード制約！リフや有休は公休に含めない）
    function checkPureOffIntervalForStaff(grid, s, numDays, staffObj) {
        let streak = 0;
        if (staffObj && staffObj.prevDays) {
            for (let p = staffObj.prevDays.length - 1; p >= 0; p--) {
                if (!isPurePublicOffSymbol(staffObj.prevDays[p])) streak++;
                else break;
            }
        }
        for (let d = 0; d < numDays; d++) {
            const c = grid[s] ? grid[s][d] : null;
            const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
            if (!isPurePublicOffSymbol(sym)) {
                streak++;
                if (streak > 6) return false;
            } else {
                streak = 0;
            }
        }
        return true;
    }

    // -------------------------------------------------------------------------
    // 1. マスターテーブル: 平日ブレ最小化 / 休日ブレ最小化
    // -------------------------------------------------------------------------
    function executeMasterBalance(mode) {
        // mode: 'weekday' (平日ブレ最小化) | 'weekend' (休日ブレ最小化)
        const isWeekendMode = (mode === 'weekend');
        const modeTitle = isWeekendMode ? '休日ブレ最小化' : '平日ブレ最小化';

        const termSel = document.getElementById('masterTermSelect') || document.getElementById('termSelect');
        const curStartDate = (termSel && termSel.value) ? termSel.value : (document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01');
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        const floorConfigs = [
            { id: '1f', label: '1階' },
            { id: '2f', label: '2階' },
            { id: '3f', label: '3階' },
            { id: 'south', label: '南' }
        ];

        const floors = [];
        floorConfigs.forEach(fc => {
            const key = `shift_schedule_${fc.id}_term_${curStartDate}`;
            const raw = localStorage.getItem(key);
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    const grid = parsed.outputGrid || parsed.grid;
                    const sList = parsed.staffList || [];
                    if (grid && grid.length > 0 && sList.length > 0) {
                        floors.push({ id: fc.id, label: fc.label, grid: JSON.parse(JSON.stringify(grid)), staffList: sList, rawData: parsed });
                    }
                } catch (e) {
                    console.error(`Error loading floor ${fc.id}:`, e);
                }
            }
        });

        if (floors.length === 0) {
            showToast('⚠️ 各フロアの勤務表データが見つかりません。先に各病棟で「勤務表を自動生成する」を実行してください。');
            return;
        }

        // 対象日の抽出
        const targetDays = [];
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const isWknd = di ? (di.wIdx === 5 || di.wIdx === 6 || di.isHoliday) : ((d % 7 === 5) || (d % 7 === 6));
            if (isWeekendMode && isWknd) targetDays.push(d);
            else if (!isWeekendMode && !isWknd) targetDays.push(d);
        }

        if (targetDays.length < 2) {
            showToast('⚠️ 平準化対象の日数が不足しています。');
            return;
        }

        // 全館出勤実数合計を計算
        function getMasterDailyReal(d) {
            let total = 0;
            floors.forEach(fl => {
                fl.staffList.forEach((st, s) => {
                    if (st.isUnused) return;
                    const cell = fl.grid[s] ? fl.grid[s][d] : null;
                    const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                    if (isWorkSymbol(sym)) {
                        let w = 1.0;
                        if (st.isZeroCount || sym === '出張') w = 0.0;
                        else if (st.isHalf || sym.includes('/')) w = 0.5;
                        total += w;
                    }
                });
            });
            return total;
        }

        // 各フロア単体の出勤実数
        function getFloorDailyReal(fl, d) {
            let r = 0;
            fl.staffList.forEach((st, s) => {
                if (st.isUnused) return;
                const cell = fl.grid[s] ? fl.grid[s][d] : null;
                const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                if (isWorkSymbol(sym)) {
                    let w = 1.0;
                    if (st.isZeroCount || sym === '出張') w = 0.0;
                    else if (st.isHalf || sym.includes('/')) w = 0.5;
                    r += w;
                }
            });
            return r;
        }

        // スワップ安全性検証
        function canSwapStaff(fl, s, workD, offD) {
            const st = fl.staffList[s];
            if (st.isUnused || st.isSectionChief) return false;

            const cellWork = fl.grid[s][workD];
            const cellOff = fl.grid[s][offD];
            const symWork = (cellWork && typeof cellWork === 'object') ? cellWork.symbol : (cellWork || '');
            const symOff = (cellOff && typeof cellOff === 'object') ? cellOff.symbol : (cellOff || '');

            // 出勤記号（○ または STの早番）と公休（休）のスワップ
            const isValidWork = (symWork === SYMBOLS.WORK || symWork === '〇' || (isST && symWork === '早'));
            if (!isValidWork || symOff !== SYMBOLS.OFF) return false;
            if (cellWork.isFixed || cellOff.isFixed) return false;

            // 特殊勤務翌日休の保護
            if (workD > 0) {
                const prevW = fl.grid[s][workD - 1] ? (fl.grid[s][workD - 1].symbol || fl.grid[s][workD - 1]) : '';
                if (isRestrictedSpecial(prevW)) return false;
            }
            if (offD > 0) {
                const prevO = fl.grid[s][offD - 1] ? (fl.grid[s][offD - 1].symbol || fl.grid[s][offD - 1]) : '';
                if (isRestrictedSpecial(prevO)) return false;
            }

            // スケ可保護
            if (st.canSched) {
                let schedCountWork = 0;
                fl.staffList.forEach((oS, oIdx) => {
                    if (oIdx !== s && !oS.isUnused && oS.canSched) {
                        const oSym = fl.grid[oIdx][workD] ? (fl.grid[oIdx][workD].symbol || fl.grid[oIdx][workD]) : '';
                        if (isWorkSymbol(oSym)) schedCountWork++;
                    }
                });
                if (schedCountWork < 2) return false;
            }

            // 仮想スワップして検証
            fl.grid[s][workD] = { symbol: SYMBOLS.OFF, isFixed: false };
            fl.grid[s][offD] = { symbol: SYMBOLS.WORK, isFixed: false };

            // 1. 公休間隔6日以内チェック
            const intervalOk = checkPureOffIntervalForStaff(fl.grid, s, numDays, st);
            if (!intervalOk) {
                fl.grid[s][workD] = cellWork;
                fl.grid[s][offD] = cellOff;
                return false;
            }

            // 2. 連勤・週休チェック
            const simSeq = [];
            if (st.prevDays) {
                for (let p = 0; p < st.prevDays.length; p++) simSeq.push(st.prevDays[p]);
            }
            for (let d = 0; d < numDays; d++) {
                const c = fl.grid[s][d];
                simSeq.push((c && typeof c === 'object') ? (c.symbol || '') : (c || ''));
            }

            let maxConsec = st.allow6Consec ? 6 : 5;
            let consec = 0;
            let consecValid = true;
            for (let idx = 0; idx < simSeq.length; idx++) {
                if (isWorkSymbol(simSeq[idx])) {
                    consec++;
                    if (consec > maxConsec) { consecValid = false; break; }
                } else {
                    consec = 0;
                }
            }

            // ★ 週休2日チェック（6連勤可OFFのスタッフのみ、出張・半休除き各週5勤以内）
            let weekValid = true;
            const masterWeekSpans = (typeof getSunToSatWeekSpans === 'function') ? getSunToSatWeekSpans(term.dates, numDays) : (term.weekSpans || []);
            if (!st.allow6Consec && masterWeekSpans.length > 0) {
                for (const wSpan of masterWeekSpans) {
                    let wWork = 0;
                    for (const wd of wSpan) {
                        const c = fl.grid[s][wd];
                        const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                        if (isWorkSymbol(sym) && sym !== SYMBOLS.TRIP && !isHalfDuty(sym)) wWork++;
                    }
                    if (wWork > 5) { weekValid = false; break; }
                }
            }

            // 元に戻す
            fl.grid[s][workD] = cellWork;
            fl.grid[s][offD] = cellOff;

            return consecValid && weekValid;
        }

        let totalSwaps = 0;
        const maxIter = 50;

        for (let iter = 0; iter < maxIter; iter++) {
            const loads = targetDays.map(d => ({ day: d, load: getMasterDailyReal(d) }));
            loads.sort((a, b) => b.load - a.load);

            const maxItem = loads[0];
            const minItem = loads[loads.length - 1];

            if (maxItem.load - minItem.load <= 1.0) break;

            let swapped = false;
            for (let h = 0; h < Math.min(4, loads.length); h++) {
                const maxD = loads[h].day;
                for (let l = loads.length - 1; l >= Math.max(0, loads.length - 4); l--) {
                    const minD = loads[l].day;
                    if (loads[h].load - loads[l].load <= 1.0) continue;

                    for (const fl of floors) {
                        const flMax = getFloorDailyReal(fl, maxD);
                        const flMin = getFloorDailyReal(fl, minD);
                        if (flMax < flMin) continue; // フロア単体のブレ悪化防止

                        for (let s = 0; s < fl.staffList.length; s++) {
                            if (canSwapStaff(fl, s, maxD, minD)) {
                                fl.grid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                                fl.grid[s][minD] = { symbol: SYMBOLS.WORK, isFixed: false };
                                totalSwaps++;
                                swapped = true;
                                break;
                            }
                        }
                        if (swapped) break;
                    }
                    if (swapped) break;
                }
                if (swapped) break;
            }
            if (!swapped) break;
        }

        // 変更を localStorage に保存
        floors.forEach(fl => {
            const key = `shift_schedule_${fl.id}_term_${curStartDate}`;
            const toSave = Object.assign({}, fl.rawData, {
                outputGrid: fl.grid,
                updatedAt: new Date().toISOString()
            });
            try {
                localStorage.setItem(key, JSON.stringify(toSave));
            } catch (e) {
                console.error(`Error saving floor ${fl.id}:`, e);
            }
        });

        if (typeof renderMasterIntegrationView === 'function') {
            renderMasterIntegrationView();
        }
        if (typeof renderStatsDashboard === 'function' && lastSolveResult && lastSolveResult.stats) {
            renderStatsDashboard(lastSolveResult.stats);
        }

        if (totalSwaps > 0) {
            showToast(`⚡ 全フロアの${modeTitle}を実施しました（計 ${totalSwaps} 箇所の公休を安全微調整）`);
        } else {
            showToast(`✅ すでに全フロアの${modeTitle}は最小ブレ（均等状態）に保たれています`);
        }
    }

    function handleMasterBalanceWeekday() {
        executeMasterBalance('weekday');
    }

    function handleMasterBalanceWeekend() {
        executeMasterBalance('weekend');
    }

    // -------------------------------------------------------------------------
    // 2. 単体フロア（1階〜南、ST）: 平日ブレ最小化 / 休日ブレ最小化 / STブレ最小化（ver.40.4 多段探索エンジン）
    // -------------------------------------------------------------------------
    function executeSingleFloorBalance(mode) {
        // mode: 'weekday' | 'weekend' | 'all' (ST用)
        const isWeekday = (mode === 'weekday');
        const isWeekend = (mode === 'weekend');
        const isAll = (mode === 'all');
        const modeTitle = isAll ? 'ブレ最小化' : (isWeekday ? '平日ブレ最小化' : '休日ブレ最小化');

        const curStartDate = document.getElementById('termSelect')?.value || document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        let targetGrid = null;
        if (lastSolveResult && lastSolveResult.grid && lastSolveResult.grid.length > 0) {
            targetGrid = lastSolveResult.grid;
        } else if (lastScheduler && lastScheduler.grid && lastScheduler.grid.length > 0) {
            targetGrid = lastScheduler.grid;
        }

        if (!targetGrid || targetGrid.length === 0) {
            showToast('⚠️ 先に「勤務表を自動生成する」を実行してください。');
            return;
        }

        const targetDays = [];
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const isWknd = di ? (di.wIdx === 5 || di.wIdx === 6 || di.isHoliday) : ((d % 7 === 5) || (d % 7 === 6));
            if (isAll) targetDays.push(d);
            else if (isWeekend && isWknd) targetDays.push(d);
            else if (isWeekday && !isWknd) targetDays.push(d);
        }

        if (targetDays.length < 2) {
            showToast('⚠️ 平準化対象の日数が不足しています。');
            return;
        }

        pushHistory(); // ★ ver.37.6: ブレ最小化実行前の状態を履歴記録（「↩ 戻る」対応）

        // ★ ver.40.4: 連携ST実数・ハーフマン実数・日別補正を正確に加味した基準負荷を使用
        const linkedStWorkArr = (!isST && !isLife && typeof getLinkedSTDailyWork === 'function') ? getLinkedSTDailyWork() : null;
        const linkedLifeWorkArr = (!isST && !isLife && typeof getLinkedLifeDailyWork === 'function') ? getLinkedLifeDailyWork() : null;

        const baseExternal = new Array(numDays).fill(0);
        for (let d = 0; d < numDays; d++) {
            const stW = (linkedStWorkArr && linkedStWorkArr[d]) ? linkedStWorkArr[d] : 0;
            const haW = (linkedLifeWorkArr && linkedLifeWorkArr[d]) ? linkedLifeWorkArr[d] : 0;
            const offVal = (typeof dayOffsets !== 'undefined' && dayOffsets && dayOffsets[d]) ? dayOffsets[d] : 0;
            baseExternal[d] = stW + haW - offVal;
        }

        const staffWeights = staffList.map(st => {
            if (!st || st.isUnused || st.isZeroCount) return 0;
            return st.isHalf ? 0.5 : 1.0;
        });

        function getCellSym(cell) {
            return (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
        }

        function computeLoadsFromGrid(grid) {
            const loads = new Array(numDays).fill(0);
            for (let d = 0; d < numDays; d++) {
                let r = baseExternal[d];
                for (let s = 0; s < staffList.length; s++) {
                    const wBase = staffWeights[s];
                    if (wBase <= 0) continue;
                    const sym = getCellSym(grid[s] ? grid[s][d] : null);
                    if (isWorkSymbol(sym) && sym !== '出張' && sym !== '出') {
                        r += wBase;
                    } else if (isHalfDuty(sym)) {
                        r += wBase * 0.5;
                    }
                }
                loads[d] = Math.round(r * 100) / 100;
            }
            return loads;
        }

        function evalScore(loads) {
            let maxV = -Infinity, minV = Infinity, sum = 0;
            for (let i = 0; i < targetDays.length; i++) {
                const v = loads[targetDays[i]];
                if (v > maxV) maxV = v;
                if (v < minV) minV = v;
                sum += v;
            }
            const avg = sum / targetDays.length;
            let variance = 0;
            for (let i = 0; i < targetDays.length; i++) {
                const diff = loads[targetDays[i]] - avg;
                variance += diff * diff;
            }
            return {
                spread: Math.round((maxV - minV) * 100) / 100,
                variance: Math.round(variance * 10000) / 10000,
                max: maxV,
                min: minV
            };
        }

        function isBetterScore(a, b) {
            if (a.spread < b.spread - 0.001) return true;
            if (a.spread > b.spread + 0.001) return false;
            return a.variance < b.variance - 0.005;
        }

        function cloneGrid(grid) {
            return grid.map(row => row.map(c => (c && typeof c === 'object') ? { ...c } : c));
        }

        function shuffleCopy(arr) {
            const a = arr.slice();
            for (let i = a.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
            }
            return a;
        }

        // ★ ver.40.4: 仕様書全ハード制約（公休間隔6日・連勤上限・週休2日[6連勤可OFF]・5連勤後2連休・特殊勤務翌日休・1勤特殊勤務禁止）を厳密検証
        const balanceWeekSpans = (typeof getSunToSatWeekSpans === 'function') ? getSunToSatWeekSpans(term.dates, numDays) : (term.weekSpans || []);
        function isStaffRowValid(grid, s) {
            const st = staffList[s];
            if (!checkPureOffIntervalForStaff(grid, s, numDays, st)) return false;

            // 週休2日チェック（6連勤可OFFのスタッフは日〜土の各週で出勤5日以内・出張/半休除く）
            if (!st.allow6Consec && balanceWeekSpans.length > 0) {
                for (const wSpan of balanceWeekSpans) {
                    let wWork = 0;
                    for (const wd of wSpan) {
                        const sym = getCellSym(grid[s][wd]);
                        if (sym && isWorkSymbol(sym) && sym !== SYMBOLS.TRIP && !isHalfDuty(sym)) wWork++;
                    }
                    if (wWork > 5) return false;
                }
            }

            const simSeq = [];
            if (st.prevDays && Array.isArray(st.prevDays)) {
                for (let p = 0; p < st.prevDays.length; p++) simSeq.push(st.prevDays[p] || '');
            }
            const prevLen = simSeq.length;
            for (let d = 0; d < numDays; d++) {
                simSeq.push(getCellSym(grid[s][d]));
            }

            const maxConsec = st.allow6Consec ? 6 : 5;
            let consec = 0;
            for (let i = 0; i < simSeq.length; i++) {
                const sym = simSeq[i];
                const isW = isWorkSymbol(sym);
                if (isW) {
                    consec++;
                    if (consec > maxConsec) return false;
                    // 特殊勤務翌日休日保護（係長除く）
                    if (!st.isSectionChief && isRestrictedSpecial(sym) && i + 1 < simSeq.length) {
                        if (isWorkSymbol(simSeq[i + 1])) return false;
                    }
                    // 1勤時の特殊勤務禁止（前後とも非出勤の単独出勤日に早・遅・E・ハヤ・オソ・イブは不可）
                    if (i >= prevLen && isRestrictedSpecial(sym)) {
                        const prevIsWork = (i > 0) ? isWorkSymbol(simSeq[i - 1]) : true;
                        const nextIsWork = (i + 1 < simSeq.length) ? isWorkSymbol(simSeq[i + 1]) : true;
                        if (!prevIsWork && !nextIsWork) return false;
                    }
                } else {
                    // 5連勤・6連勤直後の単休禁止（5連勤以上して翌日が休日なのにその次が出勤）
                    if (consec >= 5 && i >= prevLen) {
                        if (i + 1 < simSeq.length && isWorkSymbol(simSeq[i + 1])) {
                            return false;
                        }
                    }
                    consec = 0;
                }
            }
            return true;
        }

        function canSwapStaffOnGrid(grid, s, workD, offD) {
            const st = staffList[s];
            if (!st || st.isUnused || st.isSectionChief || staffWeights[s] <= 0) return false;

            const cellWork = grid[s][workD];
            const cellOff = grid[s][offD];
            const symWork = getCellSym(cellWork);
            const symOff = getCellSym(cellOff);

            const isValidWork = (symWork === SYMBOLS.WORK || symWork === '〇' || (isST && symWork === '早'));
            if (!isValidWork || symOff !== SYMBOLS.OFF) return false;
            if ((cellWork && cellWork.isFixed) || (cellOff && cellOff.isFixed)) return false;

            // 一般病棟: スケ可ON日勤「○」>=2、役職>=2、専従>=3 の毎日属性保護
            if (!isST && !isLife) {
                if (st.canSched) {
                    let schedCount = 0;
                    for (let o = 0; o < staffList.length; o++) {
                        if (o === s || !staffList[o] || staffList[o].isUnused || !staffList[o].canSched) continue;
                        const oSym = getCellSym(grid[o][workD]);
                        if (oSym === SYMBOLS.WORK || oSym === '〇') schedCount++;
                    }
                    if (schedCount < 2) return false;
                }
                if (st.isRole) {
                    let roleCount = 0;
                    for (let o = 0; o < staffList.length; o++) {
                        if (o === s || !staffList[o] || staffList[o].isUnused || !staffList[o].isRole) continue;
                        const oSym = getCellSym(grid[o][workD]);
                        if (isWorkSymbol(oSym) && oSym !== SYMBOLS.TRIP) roleCount++;
                    }
                    if (roleCount < 2) return false;
                }
                if (st.isDedicated) {
                    let dedCount = 0;
                    for (let o = 0; o < staffList.length; o++) {
                        if (o === s || !staffList[o] || staffList[o].isUnused || !staffList[o].isDedicated) continue;
                        const oSym = getCellSym(grid[o][workD]);
                        if (isWorkSymbol(oSym) && oSym !== SYMBOLS.TRIP) dedCount++;
                    }
                    if (dedCount < 3) return false;
                }
            }

            // 仮スワップして行全体の全ハード制約を検証
            grid[s][workD] = { symbol: SYMBOLS.OFF, isFixed: false };
            grid[s][offD] = { symbol: symWork, isFixed: false };
            const ok = isStaffRowValid(grid, s);
            grid[s][workD] = cellWork;
            grid[s][offD] = cellOff;
            return ok;
        }

        function applySwap(grid, loads, s, workD, offD) {
            const symWork = getCellSym(grid[s][workD]) || SYMBOLS.WORK;
            const w = staffWeights[s];
            grid[s][workD] = { symbol: SYMBOLS.OFF, isFixed: false };
            grid[s][offD] = { symbol: symWork, isFixed: false };
            loads[workD] = Math.round((loads[workD] - w) * 100) / 100;
            loads[offD] = Math.round((loads[offD] + w) * 100) / 100;
        }

        const staffIndices = [];
        for (let s = 0; s < staffList.length; s++) {
            if (staffList[s] && !staffList[s].isUnused && !staffList[s].isSectionChief && staffWeights[s] > 0) {
                staffIndices.push(s);
            }
        }

        // Stage 1: 全対象日ペアの1手直接スワップ（分散・ブレ幅を確実に減少させる最良手を反復）
        function runGreedy1Step(grid, loads) {
            let swaps = 0;
            for (let iter = 0; iter < 150; iter++) {
                const curScore = evalScore(loads);
                if (curScore.spread <= 0.5) break;

                const sorted = targetDays.map(d => ({ d, v: loads[d] })).sort((a, b) => b.v - a.v);
                let bestMove = null;
                let bestNextScore = curScore;

                const randStaff = shuffleCopy(staffIndices);

                for (let hi = 0; hi < sorted.length; hi++) {
                    const highD = sorted[hi].d;
                    const highV = sorted[hi].v;
                    for (let li = sorted.length - 1; li > hi; li--) {
                        const lowD = sorted[li].d;
                        const lowV = sorted[li].v;
                        const diff = highV - lowV;
                        if (diff < 0.5) break;

                        for (let si = 0; si < randStaff.length; si++) {
                            const s = randStaff[si];
                            const w = staffWeights[s];
                            if (diff <= w + 0.001 && Math.abs(diff - w) > 0.001) {
                                // 例: diff=0.5 に対して w=1.0 は逆転して悪化するのでスキップ
                                if (diff < w) continue;
                            }
                            if (diff <= w && curScore.spread <= w) continue;

                            // 事前スコア計算（高速化）
                            const origH = loads[highD], origL = loads[lowD];
                            loads[highD] = Math.round((origH - w) * 100) / 100;
                            loads[lowD] = Math.round((origL + w) * 100) / 100;
                            const nextScore = evalScore(loads);
                            loads[highD] = origH;
                            loads[lowD] = origL;

                            if (!isBetterScore(nextScore, bestNextScore)) continue;
                            if (!canSwapStaffOnGrid(grid, s, highD, lowD)) continue;

                            bestNextScore = nextScore;
                            bestMove = { s, highD, lowD };
                            if (nextScore.spread < curScore.spread - 0.001) break;
                        }
                        if (bestMove && bestNextScore.spread < curScore.spread - 0.001) break;
                    }
                    if (bestMove && bestNextScore.spread < curScore.spread - 0.001) break;
                }

                if (!bestMove) break;
                applySwap(grid, loads, bestMove.s, bestMove.highD, bestMove.lowD);
                swaps++;
            }
            return swaps;
        }

        // Stage 2: 2手チェーン探索（中継日 midD を介した2名連動スワップで局所解を突破）
        function run2StepChain(grid, loads) {
            let swaps = 0;
            for (let iter = 0; iter < 40; iter++) {
                const curScore = evalScore(loads);
                if (curScore.spread <= 0.5) break;

                const highDays = targetDays.filter(d => loads[d] >= curScore.max - 0.51).sort((a, b) => loads[b] - loads[a]);
                const lowDays = targetDays.filter(d => loads[d] <= curScore.min + 0.51).sort((a, b) => loads[a] - loads[b]);
                const midDays = shuffleCopy(targetDays);
                const randStaff = shuffleCopy(staffIndices);

                let moved = false;
                for (const highD of highDays) {
                    for (const lowD of lowDays) {
                        if (highD === lowD) continue;
                        const diff = loads[highD] - loads[lowD];
                        if (diff < 1.0) continue;

                        for (const midD of midDays) {
                            if (midD === highD || midD === lowD) continue;

                            // s1: highD(出勤) -> midD(公休) に移せる候補
                            let cand1 = -1;
                            for (const s1 of randStaff) {
                                if (staffWeights[s1] <= diff && canSwapStaffOnGrid(grid, s1, highD, midD)) {
                                    cand1 = s1;
                                    break;
                                }
                            }
                            if (cand1 < 0) continue;

                            const w = staffWeights[cand1];
                            // s2: midD(出勤) -> lowD(公休) に同じウェイトで移せる別スタッフ
                            let cand2 = -1;
                            for (const s2 of randStaff) {
                                if (s2 === cand1) continue;
                                if (Math.abs(staffWeights[s2] - w) > 0.001) continue;
                                if (canSwapStaffOnGrid(grid, s2, midD, lowD)) {
                                    cand2 = s2;
                                    break;
                                }
                            }
                            if (cand2 < 0) continue;

                            // 2手同時実行で midD は不変、highD - w、lowD + w
                            const origH = loads[highD], origL = loads[lowD];
                            loads[highD] = Math.round((origH - w) * 100) / 100;
                            loads[lowD] = Math.round((origL + w) * 100) / 100;
                            const nextScore = evalScore(loads);
                            loads[highD] = origH;
                            loads[lowD] = origL;

                            if (isBetterScore(nextScore, curScore)) {
                                applySwap(grid, loads, cand1, highD, midD);
                                applySwap(grid, loads, cand2, midD, lowD);
                                swaps += 2;
                                moved = true;
                                break;
                            }
                        }
                        if (moved) break;
                    }
                    if (moved) break;
                }
                if (!moved) break;
            }
            return swaps;
        }

        // 初期状態の評価
        const initLoads = computeLoadsFromGrid(targetGrid);
        const initScore = evalScore(initLoads);

        let workGrid = cloneGrid(targetGrid);
        let workLoads = initLoads.slice();
        let totalSwaps = 0;

        // 初期圧縮（Stage 1 -> Stage 2 -> Stage 1）
        totalSwaps += runGreedy1Step(workGrid, workLoads);
        totalSwaps += run2StepChain(workGrid, workLoads);
        totalSwaps += runGreedy1Step(workGrid, workLoads);

        let bestGrid = cloneGrid(workGrid);
        let bestLoads = workLoads.slice();
        let bestScore = evalScore(bestLoads);

        // Stage 3: プラトー解放＆再圧縮（最大15ラウンド、2回目以降の押下でも別解からさらに改善）
        const maxKickRounds = (bestScore.spread > 0.5) ? 15 : 0;
        for (let round = 0; round < maxKickRounds; round++) {
            if (bestScore.spread <= 0.5) break;

            const trialGrid = cloneGrid(bestGrid);
            const trialLoads = bestLoads.slice();
            let kicked = 0;
            const kickTarget = 4 + (round % 5); // 4〜8手の安全な横移動で詰まりをほぐす

            for (let attempt = 0; attempt < 120 && kicked < kickTarget; attempt++) {
                const s = staffIndices[Math.floor(Math.random() * staffIndices.length)];
                const d1 = targetDays[Math.floor(Math.random() * targetDays.length)];
                const d2 = targetDays[Math.floor(Math.random() * targetDays.length)];
                if (d1 === d2) continue;

                const w = staffWeights[s];
                // 横移動でブレ幅が過度に広がらない範囲（+1.0以内）に抑える
                const afterH = trialLoads[d1] - w;
                const afterL = trialLoads[d2] + w;
                if (afterL > bestScore.max + 1.0 || afterH < bestScore.min - 1.0) continue;

                if (canSwapStaffOnGrid(trialGrid, s, d1, d2)) {
                    applySwap(trialGrid, trialLoads, s, d1, d2);
                    kicked++;
                }
            }
            if (kicked === 0) continue;

            const s1 = runGreedy1Step(trialGrid, trialLoads);
            const s2 = run2StepChain(trialGrid, trialLoads);
            const s3 = runGreedy1Step(trialGrid, trialLoads);
            const trialScore = evalScore(trialLoads);

            if (isBetterScore(trialScore, bestScore)) {
                bestGrid = trialGrid;
                bestLoads = trialLoads;
                bestScore = trialScore;
                totalSwaps += kicked + s1 + s2 + s3;
            }
        }

        // 最良解を targetGrid に反映（改善があった場合のみ）
        const improved = isBetterScore(bestScore, initScore);
        if (improved) {
            for (let s = 0; s < bestGrid.length; s++) {
                targetGrid[s] = bestGrid[s];
            }
        }

        const updatedStats = calculateGridStats(targetGrid);
        if (lastSolveResult) {
            lastSolveResult.grid = targetGrid;
            lastSolveResult.stats = updatedStats;
        }
        if (lastScheduler) {
            lastScheduler.grid = targetGrid;
        }

        renderOutputTable(targetGrid, updatedStats);
        if (typeof renderStatsDashboard === 'function' && updatedStats) {
            renderStatsDashboard(updatedStats);
        }
        saveCurrentTermToStorage();

        if (improved) {
            showToast(`⚡ ${modeTitle}: ブレ幅 ${initScore.spread} → ${bestScore.spread} に改善！（制約厳守・実数 ${bestScore.min}〜${bestScore.max}）`);
        } else {
            showToast(`✅ ${modeTitle}: 制約厳守の範囲で最小ブレ（ブレ幅 ${bestScore.spread}・実数 ${bestScore.min}〜${bestScore.max}）に到達しています`);
        }
    }

    function handleFloorBalanceWeekday() {
        executeSingleFloorBalance('weekday');
    }

    function handleFloorBalanceWeekend() {
        executeSingleFloorBalance('weekend');
    }

    function handleSTBalance() {
        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        let targetGrid = (lastSolveResult && lastSolveResult.grid) || (lastScheduler && lastScheduler.grid) || (typeof extractCurrentOutputGrid === 'function' ? extractCurrentOutputGrid() : []);
        if (!targetGrid || targetGrid.length === 0) {
            showToast('⚠️ 先に「勤務表を自動生成する」を実行してください。');
            return;
        }

        pushHistory(); // ★ ver.37.6: STブレ最小化実行前の状態を履歴記録（「↩ 戻る」対応）

        // ★ ユーザー指示: STテーブル 2段階調整（①各階平均化 ➔ ②全階平均化）
        // ① 各階（1F, 2F, 3F, 南）の出勤実数を 2.0〜2.5名（整数換算2〜3名）に厳密平準化
        // ② 各階の平準化を崩さずに全階合計実数を 10.0〜11.0名（ブレ幅1.0名以内）に極限まで平均化！
        const stFloors = ['1F', '2F', '3F', '南'];
        let totalSwapsPhase1 = 0;

        function canSwapST(s, workD, offD) {
            const st = staffList[s];
            if (!st || st.isUnused) return false;

            const cellWork = targetGrid[s][workD];
            const cellOff = targetGrid[s][offD];
            const symWork = (cellWork && typeof cellWork === 'object') ? cellWork.symbol : (cellWork || '');
            const symOff = (cellOff && typeof cellOff === 'object') ? cellOff.symbol : (cellOff || '');

            const isValidWork = (symWork === SYMBOLS.WORK || symWork === '〇' || symWork === '早');
            if (!isValidWork || symOff !== SYMBOLS.OFF) return false;
            if (cellWork.isFixed || cellOff.isFixed) return false;

            // スケ可保護（同フロア内で当日のスケ可出勤が1名未満になるのを防止）
            if (st.canSched) {
                let schedWorkCount = 0;
                staffList.forEach((otherSt, oS) => {
                    if (oS !== s && !otherSt.isUnused && otherSt.canSched) {
                        const isSameFloor = (otherSt.floor === st.floor) || (otherSt.floor && st.floor && (otherSt.floor.includes(st.floor) || st.floor.includes(otherSt.floor)));
                        if (isSameFloor) {
                            const oSym = (targetGrid[oS][workD] && targetGrid[oS][workD].symbol) || '';
                            if (isWorkSymbol(oSym)) schedWorkCount++;
                        }
                    }
                });
                if (schedWorkCount === 0) return false;
            }

            // ★ ver.41.0: ST全階合計「専従（isFullTime）」毎日2名以上保護
            if (st.isFullTime) {
                let ftWorkCount = 0;
                for (let oS = 0; oS < staffList.length; oS++) {
                    if (oS === s || !staffList[oS] || staffList[oS].isUnused || !staffList[oS].isFullTime) continue;
                    const oSym = (targetGrid[oS][workD] && targetGrid[oS][workD].symbol) || '';
                    if (isWorkSymbol(oSym) && oSym !== SYMBOLS.TRIP) ftWorkCount++;
                }
                if (ftWorkCount < 2) return false;
            }

            // 仮スワップ
            const origSym = symWork;
            targetGrid[s][workD] = { symbol: SYMBOLS.OFF, isFixed: false };
            targetGrid[s][offD] = { symbol: origSym, isFixed: false };

            // 1. 連勤チェック（前ターム引き継ぎ含む最大5連勤／6連勤可6）＋ 5連勤直後2連休 ＋ 特殊勤務翌日休・1勤特殊勤務禁止
            const simSeq = [];
            if (st.prevDays && Array.isArray(st.prevDays)) {
                for (let p = 0; p < st.prevDays.length; p++) simSeq.push(st.prevDays[p] || '');
            }
            const prevLen = simSeq.length;
            for (let d = 0; d < numDays; d++) {
                const c = targetGrid[s][d];
                simSeq.push((c && typeof c === 'object') ? (c.symbol || '') : (c || ''));
            }
            let maxConsec = st.allow6Consec ? 6 : 5;
            let consec = 0;
            let consecValid = true;
            for (let i = 0; i < simSeq.length; i++) {
                const sym = simSeq[i];
                if (isWorkSymbol(sym)) {
                    consec++;
                    if (consec > maxConsec) { consecValid = false; break; }
                    if (!st.isSectionChief && isRestrictedSpecial(sym) && i + 1 < simSeq.length) {
                        if (isWorkSymbol(simSeq[i + 1])) { consecValid = false; break; }
                    }
                    if (i >= prevLen && isRestrictedSpecial(sym)) {
                        const prevIsWork = (i > 0) ? isWorkSymbol(simSeq[i - 1]) : true;
                        const nextIsWork = (i + 1 < simSeq.length) ? isWorkSymbol(simSeq[i + 1]) : true;
                        if (!prevIsWork && !nextIsWork) { consecValid = false; break; }
                    }
                } else {
                    if (consec >= 5 && i >= prevLen) {
                        if (i + 1 < simSeq.length && isWorkSymbol(simSeq[i + 1])) {
                            consecValid = false; break;
                        }
                    }
                    consec = 0;
                }
            }

            // 2. 週休2日チェック（6連勤可OFFのスタッフのみ、出張・半休除き各週5勤以内）
            let weekValid = true;
            const stWeekSpans = (typeof getSunToSatWeekSpans === 'function') ? getSunToSatWeekSpans(term.dates, numDays) : (term.weekSpans || []);
            if (!st.allow6Consec && stWeekSpans.length > 0) {
                for (const wSpan of stWeekSpans) {
                    let wWork = 0;
                    for (const wd of wSpan) {
                        const sym = (targetGrid[s][wd] && targetGrid[s][wd].symbol) || '';
                        if (isWorkSymbol(sym) && sym !== SYMBOLS.TRIP && !isHalfDuty(sym)) wWork++;
                    }
                    if (wWork > 5) { weekValid = false; break; }
                }
            }

            // 3. 労基法公休間隔（最大6日以内）
            let pureOffValid = checkPureOffIntervalForStaff(targetGrid, s, numDays, st);

            // 元に戻す
            targetGrid[s][workD] = cellWork;
            targetGrid[s][offD] = cellOff;

            return consecValid && weekValid && pureOffValid;
        }

        function getFloorDailyReal(flKey, d) {
            let r = 0;
            staffList.forEach((st, s) => {
                if (!st.isUnused && (st.floor === flKey || (st.floor && st.floor.includes(flKey)))) {
                    const cell = targetGrid[s][d];
                    const sym = (cell && typeof cell === 'object') ? cell.symbol : (cell || '');
                    if (isWorkSymbol(sym)) {
                        const w = st.isZeroCount ? 0.0 : (st.isHalf ? 0.5 : 1.0);
                        r += w;
                    }
                }
            });
            return r;
        }

        // ==========================================
        // 第1段階: 各階平均化（各フロアを2.0〜2.5名へ平準化）
        // ==========================================
        stFloors.forEach(flKey => {
            const flStaff = [];
            staffList.forEach((st, s) => {
                if (!st.isUnused && (st.floor === flKey || (st.floor && st.floor.includes(flKey)))) {
                    flStaff.push(s);
                }
            });
            if (flStaff.length === 0) return;

            for (let iter = 0; iter < 40; iter++) {
                const loads = [];
                for (let d = 0; d < numDays; d++) {
                    loads.push({ day: d, load: getFloorDailyReal(flKey, d) });
                }
                loads.sort((a, b) => b.load - a.load);

                const maxItem = loads[0];
                const minItem = loads[loads.length - 1];
                if (maxItem.load - minItem.load <= 0.6) break;

                let swapped = false;
                for (let h = 0; h < loads.length; h++) {
                    const maxD = loads[h].day;
                    for (let l = loads.length - 1; l >= 0; l--) {
                        const minD = loads[l].day;
                        if (loads[h].load - loads[l].load <= 0.6) continue;

                        for (const s of flStaff) {
                            if (canSwapST(s, maxD, minD)) {
                                const origSym = (targetGrid[s][maxD] && targetGrid[s][maxD].symbol) || SYMBOLS.WORK;
                                targetGrid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                                targetGrid[s][minD] = { symbol: origSym, isFixed: false };
                                totalSwapsPhase1++;
                                swapped = true;
                                break;
                            }
                        }
                        if (swapped) break;
                    }
                    if (swapped) break;
                }
                if (!swapped) break;
            }
        });

        // ==========================================
        // 第2段階: 全階平均化（全階実数合計を10.0〜11.0名へ極限平均化）
        // ==========================================
        function getTotalDailyReal(d) {
            let r = 0;
            staffList.forEach((st, s) => {
                if (st.isUnused) return;
                const cell = targetGrid[s][d];
                const sym = (cell && typeof cell === 'object') ? cell.symbol : (cell || '');
                if (isWorkSymbol(sym)) {
                    const w = st.isZeroCount ? 0.0 : (st.isHalf ? 0.5 : 1.0);
                    r += w;
                }
            });
            return r;
        }

        let totalSwapsPhase2 = 0;
        for (let iter = 0; iter < 80; iter++) {
            const totalLoads = [];
            for (let d = 0; d < numDays; d++) {
                totalLoads.push({ day: d, load: getTotalDailyReal(d) });
            }
            totalLoads.sort((a, b) => b.load - a.load);

            const maxItem = totalLoads[0];
            const minItem = totalLoads[totalLoads.length - 1];
            // 全館実数ブレ幅が1.0名以内（例: 10.0〜11.0名）になったら完全平準化達成！
            if (maxItem.load - minItem.load <= 1.0) break;

            let swapped = false;
            for (let h = 0; h < totalLoads.length; h++) {
                const maxD = totalLoads[h].day;
                for (let l = totalLoads.length - 1; l >= 0; l--) {
                    const minD = totalLoads[l].day;
                    if (totalLoads[h].load - totalLoads[l].load <= 1.0) continue;

                    // 全フロアを探索
                    for (const flKey of stFloors) {
                        const flMax = getFloorDailyReal(flKey, maxD);
                        const flMin = getFloorDailyReal(flKey, minD);
                        // フロア単体でも山から谷へのスワップであること
                        if (flMax <= flMin) continue;

                        const flStaff = [];
                        staffList.forEach((st, s) => {
                            if (!st.isUnused && (st.floor === flKey || (st.floor && st.floor.includes(flKey)))) {
                                flStaff.push(s);
                            }
                        });

                        for (const s of flStaff) {
                            const st = staffList[s];
                            const wVal = st.isZeroCount ? 0.0 : (st.isHalf ? 0.5 : 1.0);
                            // スワップ後のフロア実数が 2.0未満 または 3.0超過 にならないこと（フロア平準化を完全防衛！）
                            if (flMax - wVal < 2.0 || flMin + wVal > 3.0) continue;

                            if (canSwapST(s, maxD, minD)) {
                                const origSym = (targetGrid[s][maxD] && targetGrid[s][maxD].symbol) || SYMBOLS.WORK;
                                targetGrid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                                targetGrid[s][minD] = { symbol: origSym, isFixed: false };
                                totalSwapsPhase2++;
                                swapped = true;
                                break;
                            }
                        }
                        if (swapped) break;
                    }
                    if (swapped) break;
                }
                if (swapped) break;
            }
            if (!swapped) break;
        }

        const updatedStats = calculateGridStats(targetGrid);
        if (lastSolveResult) {
            lastSolveResult.grid = targetGrid;
            lastSolveResult.stats = updatedStats;
        }
        if (lastScheduler) {
            lastScheduler.grid = targetGrid;
        }

        renderOutputTable(targetGrid, updatedStats);
        if (typeof renderStatsDashboard === 'function' && updatedStats) {
            renderStatsDashboard(updatedStats);
        }
        saveCurrentTermToStorage();

        const totalAllSwaps = totalSwapsPhase1 + totalSwapsPhase2;
        if (totalAllSwaps > 0) {
            showToast('⚡ STブレ最小化（2段階調整完了）: ①各階平準化 ' + totalSwapsPhase1 + '箇所 ＋ ②全階平均化 ' + totalSwapsPhase2 + '箇所微調整（全社実数ブレ幅1名以内に極小化）');
        } else {
            showToast('✅ すでにST各階および全階合計の出勤実数は最小ブレ（均等状態）に保たれています');
        }
    }

    // -------------------------------------------------------------------------
    // 3. 生活期テーブル: 訪問ブレ最小化 / 通所ブレ最小化
    // -------------------------------------------------------------------------
    function handleLifeBalanceVisit() {
        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        let targetGrid = (lastSolveResult && lastSolveResult.grid) || (lastScheduler && lastScheduler.grid) || (typeof extractCurrentOutputGrid === 'function' ? extractCurrentOutputGrid() : []);
        if (!targetGrid || targetGrid.length === 0) {
            showToast('⚠️ 先に「勤務表を自動生成する」を実行してください。');
            return;
        }

        const visitStaff = [];
        staffList.forEach((st, s) => {
            if (st.isUnused || st.isSectionChief) return;
            const sec = st.lifeSection || '';
            if (sec === '訪問') {
                visitStaff.push(s);
            }
        });

        // ★ ユーザー指示: 訪問は祝日も平日扱い（稼働日）！土日のみ除外
        const weekdays = [];
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const isSatSun = di ? (di.wIdx === 5 || di.wIdx === 6) : ((d % 7 === 5) || (d % 7 === 6));
            if (!isSatSun) weekdays.push(d);
        }

        if (visitStaff.length === 0 || weekdays.length < 2) {
            showToast('⚠️ 訪問スタッフデータが不足しています。');
            return;
        }

        pushHistory(); // ★ ver.37.6: 訪問ブレ最小化実行前の状態を履歴記録（「↩ 戻る」対応）

        function getVisitDailyReal(d) {
            let r = 0;
            visitStaff.forEach(s => {
                const cell = targetGrid[s][d];
                const sym = (cell && typeof cell === 'object') ? cell.symbol : (cell || '');
                if (isWorkSymbol(sym)) {
                    r += (staffList[s].isZeroCount ? 0.0 : (staffList[s].isHalf ? 0.5 : 1.0));
                }
            });
            return r;
        }

        let totalSwaps = 0;
        for (let iter = 0; iter < 40; iter++) {
            const loads = weekdays.map(d => ({ day: d, load: getVisitDailyReal(d) }));
            loads.sort((a, b) => b.load - a.load);

            const maxItem = loads[0];
            const minItem = loads[loads.length - 1];
            if (maxItem.load - minItem.load <= 0.6) break;

            let swapped = false;
            for (let h = 0; h < Math.min(3, loads.length); h++) {
                const maxD = loads[h].day;
                for (let l = loads.length - 1; l >= Math.max(0, loads.length - 3); l--) {
                    const minD = loads[l].day;
                    if (loads[h].load - loads[l].load <= 0.6) continue;

                    for (const s of visitStaff) {
                        const cellMax = targetGrid[s][maxD];
                        const cellMin = targetGrid[s][minD];
                        const symMax = (cellMax && typeof cellMax === 'object') ? cellMax.symbol : (cellMax || '');
                        const symMin = (cellMin && typeof cellMin === 'object') ? cellMin.symbol : (cellMin || '');

                        if (symMax === SYMBOLS.WORK && !cellMax.isFixed && symMin === SYMBOLS.OFF && !cellMin.isFixed) {
                            if (symMax === SYMBOLS.H8 || symMin === SYMBOLS.H8) continue; // 8時は維持

                            targetGrid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                            targetGrid[s][minD] = { symbol: SYMBOLS.WORK, isFixed: false };

                            if (checkPureOffIntervalForStaff(targetGrid, s, numDays, staffList[s])) {
                                totalSwaps++;
                                swapped = true;
                                break;
                            } else {
                                targetGrid[s][maxD] = cellMax;
                                targetGrid[s][minD] = cellMin;
                            }
                        }
                    }
                    if (swapped) break;
                }
                if (swapped) break;
            }
            if (!swapped) break;
        }

        const updatedStats = calculateGridStats(targetGrid);
        if (lastSolveResult) {
            lastSolveResult.grid = targetGrid;
            lastSolveResult.stats = updatedStats;
        }
        if (lastScheduler) {
            lastScheduler.grid = targetGrid;
        }

        renderOutputTable(targetGrid, updatedStats);
        if (typeof renderStatsDashboard === 'function' && updatedStats) {
            renderStatsDashboard(updatedStats);
        }
        saveCurrentTermToStorage();

        if (totalSwaps > 0) {
            showToast(`⚡ 訪問ブレ最小化を実施しました（計 ${totalSwaps} 箇所の公休を安全微調整）`);
        } else {
            showToast('✅ すでに訪問出勤実数は最小ブレ（均等状態）に保たれています');
        }
    }

    function handleLifeBalanceTsusho() {
        const curStartDate = document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        let targetGrid = (lastSolveResult && lastSolveResult.grid) || (lastScheduler && lastScheduler.grid) || (typeof extractCurrentOutputGrid === 'function' ? extractCurrentOutputGrid() : []);
        if (!targetGrid || targetGrid.length === 0) {
            showToast('⚠️ 先に「勤務表を自動生成する」を実行してください。');
            return;
        }

        // 通所スタッフ + CL2 + ハ3 + ハ南
        const tsushoStaff = [];
        const cl2Staff = [];
        staffList.forEach((st, s) => {
            if (st.isUnused || st.isSectionChief) return;
            const sec = st.lifeSection || '';
            const ha = st.haSection || '';
            if (sec === '通所' || sec === 'Cl2' || ha === 'ハ3' || ha === 'ハ南' || ha === 'ハ4') {
                tsushoStaff.push(s);
                if (sec === 'Cl2') cl2Staff.push(s);
            }
        });

        // 稼働日: 月〜土（日曜日は完全に除外！祝日は通常稼働日）
        const tsushoWorkingDays = [];
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const isSun = di ? (di.wIdx === 6) : (d % 7 === 6);
            if (!isSun) tsushoWorkingDays.push(d);
        }

        if (tsushoStaff.length === 0 || tsushoWorkingDays.length < 2) {
            showToast('⚠️ 通所スタッフデータが不足しています。');
            return;
        }

        pushHistory(); // ★ ver.37.6: 通所ブレ最小化実行前の状態を履歴記録（「↩ 戻る」対応）

        function getTsushoDailyReal(d) {
            let r = 0;
            tsushoStaff.forEach(s => {
                const cell = targetGrid[s][d];
                const sym = (cell && typeof cell === 'object') ? cell.symbol : (cell || '');
                if (isWorkSymbol(sym)) {
                    const ha = staffList[s].haSection || '';
                    const w = (ha === 'ハ3' || ha === 'ハ南' || ha === 'ハ4') ? 0.5 : (staffList[s].isZeroCount ? 0.0 : (staffList[s].isHalf ? 0.5 : 1.0));
                    r += w;
                }
            });
            return r;
        }

        function canSwapTsusho(s, workD, offD) {
            const st = staffList[s];
            if (st.isUnused) return false;

            // 日曜日は絶対に全員休み（日曜日を出勤にスワップすることは物理禁止！）
            const dateWork = term.dates[workD];
            const dateOff = term.dates[offD];
            if (dateWork && dateWork.wIdx === 6) return false;
            if (dateOff && dateOff.wIdx === 6) return false;

            const cellWork = targetGrid[s][workD];
            const cellOff = targetGrid[s][offD];
            const symWork = (cellWork && typeof cellWork === 'object') ? cellWork.symbol : (cellWork || '');
            const symOff = (cellOff && typeof cellOff === 'object') ? cellOff.symbol : (cellOff || '');

            if (symWork !== SYMBOLS.WORK || symOff !== SYMBOLS.OFF) return false;
            if (cellWork.isFixed || cellOff.isFixed) return false;

            // CL2同士の公休重複回避
            if (cl2Staff.includes(s) && cl2Staff.length >= 2) {
                const otherCl2 = cl2Staff.find(o => o !== s);
                if (otherCl2) {
                    const otherSymAtWorkD = (targetGrid[otherCl2][workD] && targetGrid[otherCl2][workD].symbol) || '';
                    if (isHolidaySymbol(otherSymAtWorkD)) return false;
                }
            }

            // 仮スワップ
            targetGrid[s][workD] = { symbol: SYMBOLS.OFF, isFixed: false };
            targetGrid[s][offD] = { symbol: SYMBOLS.WORK, isFixed: false };

            let valid = false;
            if (lastScheduler && typeof lastScheduler.isStaffHardValid === 'function') {
                const origGrid = lastScheduler.grid;
                lastScheduler.grid = targetGrid;
                valid = lastScheduler.isStaffHardValid(s);
                lastScheduler.grid = origGrid;
            } else {
                // フォールバック判定
                let maxConsec = st.allow6Consec ? 6 : 5;
                let consec = 0, consecValid = true;
                for (let d = 0; d < numDays; d++) {
                    const sym = (targetGrid[s][d] && targetGrid[s][d].symbol) || '';
                    if (isWorkSymbol(sym)) {
                        consec++;
                        if (consec > maxConsec) { consecValid = false; break; }
                    } else consec = 0;
                }
                let weekValid = true;
                if (term.weekSpans) {
                    for (const wSpan of term.weekSpans) {
                        let wWork = 0;
                        for (const wd of wSpan) {
                            const sym = (targetGrid[s][wd] && targetGrid[s][wd].symbol) || '';
                            if (isWorkSymbol(sym)) wWork++;
                        }
                        if (wWork > 5) { weekValid = false; break; }
                    }
                }
                let pureOffValid = checkPureOffIntervalForStaff(targetGrid, s, numDays, st);
                valid = consecValid && weekValid && pureOffValid;
            }

            // 元に戻す
            targetGrid[s][workD] = cellWork;
            targetGrid[s][offD] = cellOff;

            return valid;
        }

        let totalSwaps = 0;
        // ★ フェーズ1: 週内スワップ（Intra-week Swap）
        // 各週スパンの中で月〜土の出勤実数を平準化！同一週内のため週休2日を絶対に壊さず土曜偏重を解消
        const weekSpans = (lastScheduler && lastScheduler.weekSpans) || term.weekSpans || [];
        for (let pass = 0; pass < 20; pass++) {
            let anySwapped = false;
            for (const span of weekSpans) {
                const workDaysInSpan = span.filter(d => {
                    const di = term.dates[d];
                    return di ? !di.isSun : ((d % 7) !== 6);
                });
                if (workDaysInSpan.length < 2) continue;

                for (let iter = 0; iter < 15; iter++) {
                    const loads = workDaysInSpan.map(d => ({ day: d, load: getTsushoDailyReal(d) }));
                    loads.sort((a, b) => b.load - a.load);

                    if (loads[0].load - loads[loads.length - 1].load <= 0.6) break;

                    let swapped = false;
                    for (let h = 0; h < loads.length; h++) {
                        const maxD = loads[h].day;
                        for (let l = loads.length - 1; l >= 0; l--) {
                            const minD = loads[l].day;
                            if (loads[h].load - loads[l].load <= 0.6) continue;

                            for (const s of tsushoStaff) {
                                if (canSwapTsusho(s, maxD, minD)) {
                                    targetGrid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                                    targetGrid[s][minD] = { symbol: SYMBOLS.WORK, isFixed: false };
                                    totalSwaps++;
                                    swapped = true;
                                    anySwapped = true;
                                    break;
                                }
                            }
                            if (swapped) break;
                        }
                        if (swapped) break;
                    }
                    if (!swapped) break;
                }
            }
            if (!anySwapped) break;
        }

        // ★ フェーズ2: 全体スワップ（Global Swap）
        for (let iter = 0; iter < 80; iter++) {
            const loads = tsushoWorkingDays.map(d => ({ day: d, load: getTsushoDailyReal(d) }));
            loads.sort((a, b) => b.load - a.load);

            const maxItem = loads[0];
            const minItem = loads[loads.length - 1];
            if (maxItem.load - minItem.load <= 0.6) break;

            let swapped = false;
            for (let h = 0; h < loads.length; h++) {
                const maxD = loads[h].day;
                for (let l = loads.length - 1; l >= 0; l--) {
                    const minD = loads[l].day;
                    if (loads[h].load - loads[l].load <= 0.6) continue;

                    for (const s of tsushoStaff) {
                        if (canSwapTsusho(s, maxD, minD)) {
                            targetGrid[s][maxD] = { symbol: SYMBOLS.OFF, isFixed: false };
                            targetGrid[s][minD] = { symbol: SYMBOLS.WORK, isFixed: false };
                            totalSwaps++;
                            swapped = true;
                            break;
                        }
                    }
                    if (swapped) break;
                }
                if (swapped) break;
            }
            if (!swapped) break;
        }

        const updatedStats = calculateGridStats(targetGrid);
        if (lastSolveResult) {
            lastSolveResult.grid = targetGrid;
            lastSolveResult.stats = updatedStats;
        }
        if (lastScheduler) {
            lastScheduler.grid = targetGrid;
        }

        renderOutputTable(targetGrid, updatedStats);
        if (typeof renderStatsDashboard === 'function' && updatedStats) {
            renderStatsDashboard(updatedStats);
        }
        saveCurrentTermToStorage();

        if (totalSwaps > 0) {
            showToast('⚡ 通所ブレ最小化を実施しました（制約を厳守し計 ' + totalSwaps + ' 箇所の公休を安全微調整）');
        } else {
            showToast('✅ すでに通所出勤実数は最小ブレ（均等状態）に保たれています');
        }
    }

    // ★ ユーザー指示: マスターテーブルリアルタイム制約チェック（連勤・週休・特殊勤務翌日休・不可フラグ）
    function evaluateStaffScheduleRow(staff, rowDays, dates, options = {}) {
        const numDays = rowDays.length;
        const dayConflicts = {}; // d -> Array<string>
        const errors = [];
        if (!staff || staff.isUnused || staff.isLongLeave || staff.isZeroCount || staff.lifeSection === '管理' || staff.lifeSection === 'Cl1') {
            return { dayConflicts, errors };
        }

        const sName = staff.name || 'スタッフ';
        const allow6Consec = !!staff.allow6Consec;
        const isSectionChief = !!staff.isSectionChief;
        const maxAllowed = allow6Consec ? 6 : 5;

        const addConflict = (d, reason) => {
            if (d >= 0 && d < numDays) {
                if (!dayConflicts[d]) dayConflicts[d] = [];
                if (!dayConflicts[d].includes(reason)) {
                    dayConflicts[d].push(reason);
                }
            }
        };

        const formatDate = (d) => {
            if (dates && dates[d]) {
                const di = dates[d];
                if (di.m && di.day) return `${di.m}/${di.day}`;
                if (di.label) return di.label;
            }
            return `${d + 1}日目`;
        };

        const getSym = (d) => (rowDays && rowDays[d] !== undefined) ? String(rowDays[d] || '') : '';

        // 1. 個別不可フラグチェック
        if (!isSectionChief) {
            for (let d = 0; d < numDays; d++) {
                const sym = getSym(d);
                const dLabel = formatDate(d);
                if (sym === '8時' && !staff.can8) {
                    errors.push(`【${sName}】${dLabel}に「8時」が入っていますが「8時可」ではありません。`);
                    addConflict(d, `${dLabel}: 8時可フラグOFF`);
                }
                if ((sym === '早' || sym === 'ハヤ') && staff.noEarly) {
                    errors.push(`【${sName}】${dLabel}に「${sym}」が入っていますが「早番不可」です。`);
                    addConflict(d, `${dLabel}: 早番不可`);
                }
                if ((sym === '遅' || sym === 'オソ') && staff.noLate) {
                    errors.push(`【${sName}】${dLabel}に「${sym}」が入っていますが「遅番不可」です。`);
                    addConflict(d, `${dLabel}: 遅番不可`);
                }
                if ((sym === 'E' || sym === 'イブ') && staff.noEve) {
                    errors.push(`【${sName}】${dLabel}に「${sym}」が入っていますが「E不可」です。`);
                    addConflict(d, `${dLabel}: E不可`);
                }
            }
        }

        // 2. 特殊勤務（早・遅・E・ハヤ・オソ・イブ）翌日休日チェック
        if (!isSectionChief) {
            for (let d = 0; d < numDays - 1; d++) {
                const sym = getSym(d);
                const isRestricted = (typeof isRestrictedSpecial === 'function')
                    ? isRestrictedSpecial(sym)
                    : (sym === '早' || sym === '遅' || sym === 'E' || sym === 'ハヤ' || sym === 'オソ' || sym === 'イブ');
                if (isRestricted) {
                    const nextSym = getSym(d + 1);
                    const isHoliday = (typeof isHolidaySymbol === 'function')
                        ? isHolidaySymbol(nextSym)
                        : (nextSym === '休' || nextSym === '有' || nextSym === '特' || nextSym.includes('リフ') || nextSym.startsWith('上') || nextSym.startsWith('下') || nextSym === '特休' || nextSym === '慶弔');
                    if (!isHoliday) {
                        const curLabel = formatDate(d);
                        const nextLabel = formatDate(d + 1);
                        errors.push(`【${sName}】${curLabel}の特殊勤務「${sym}」の翌日（${nextLabel}）が休日ではありません（現在:「${nextSym || '空欄'}」）。`);
                        addConflict(d, `特殊勤務「${sym}」の翌日は原則休日が必要です`);
                        addConflict(d + 1, `前日が「${sym}」のため原則休日にする必要があります`);
                    }
                }
            }
        }

        // 3. 連勤チェック（公休なし連続期間、allow6Consecなら6、通常5）
        const sequence = [];
        const pDays = staff.prevDays || [];
        const pLen = pDays.length;
        const firstDateObj = (dates && dates[0]) ? new Date(dates[0].dateStr + 'T00:00:00') : null;
        for (let p = 0; p < pLen; p++) {
            let pSym = pDays[p] || '';
            let isSatOrSun = false;
            if (firstDateObj) {
                const prevD = new Date(firstDateObj);
                prevD.setDate(prevD.getDate() - (pLen - p));
                const dow = prevD.getDay();
                if (dow === 0 || dow === 6) isSatOrSun = true;
            } else {
                if (pLen === 7 && (p === 3 || p === 4)) isSatOrSun = true;
                if (pLen === 5 && (p === 1 || p === 2)) isSatOrSun = true;
            }
            if (isSectionChief && isSatOrSun && (typeof isWorkSymbol === 'function' ? isWorkSymbol(pSym) : pSym === '○')) pSym = '休';
            sequence.push(pSym);
        }
        for (let d = 0; d < numDays; d++) sequence.push(getSym(d));

        let streakBlocks = [];
        let currentStreak = [];
        for (let idx = 0; idx < sequence.length; idx++) {
            const sym = sequence[idx];
            const isFullOff = (typeof isFullOffSymbol === 'function')
                ? isFullOffSymbol(sym)
                : (sym === '休' || sym === '-' || sym.includes('リフ') || sym.startsWith('上') || sym.startsWith('下') || sym === '特休' || sym === '慶弔');
            if (sym === '' || isFullOff) {
                if (currentStreak.length > 0) {
                    streakBlocks.push(currentStreak);
                    currentStreak = [];
                }
            } else {
                currentStreak.push(idx);
            }
        }
        if (currentStreak.length > 0) {
            streakBlocks.push(currentStreak);
        }

        streakBlocks.forEach(streak => {
            if (streak.length > maxAllowed) {
                const sIdxSeq = streak[0];
                const eIdxSeq = streak[streak.length - 1];
                const sLabel = sIdxSeq < pLen ? `前${pLen - sIdxSeq}日` : formatDate(sIdxSeq - pLen);
                const eLabel = eIdxSeq < pLen ? `前${pLen - eIdxSeq}日` : formatDate(eIdxSeq - pLen);
                const ruleMsg = allow6Consec ? '6連勤許可（7日以上連続は不可）' : '最大5連勤（6日以上連続は不可）';
                errors.push(`【${sName}】${sLabel}〜${eLabel}で公休なし${streak.length}連勤となっています（要件: ${ruleMsg}）。`);
                streak.forEach(seqDay => {
                    if (seqDay >= pLen) {
                        addConflict(seqDay - pLen, `公休なし${streak.length}連勤（上限: ${maxAllowed}日）`);
                    }
                });
            }
        });

        // 4. 5連勤・6連勤後の2連休チェック（ver.42.0: 6連勤可スタッフも6連勤後の単休をエラー検知）
        if (!isSectionChief) {
            streakBlocks.forEach(streak => {
                if (streak.length >= 5) {
                    const endIdx = streak[streak.length - 1];
                    for (let offOffset = 1; offOffset <= 2; offOffset++) {
                        const checkIdx = endIdx + offOffset;
                        if (checkIdx < sequence.length) {
                            const nSym = sequence[checkIdx];
                            const isHol = (typeof isHolidaySymbol === 'function')
                                ? isHolidaySymbol(nSym)
                                : (nSym === '休' || nSym === '有' || nSym === '特' || nSym.includes('リフ') || nSym.startsWith('上') || nSym.startsWith('下') || nSym === '特休' || nSym === '慶弔');
                            if (nSym !== '' && !isHol) {
                                const targetD = checkIdx - pLen;
                                const targetLabel = (targetD >= 0 && targetD < numDays) ? formatDate(targetD) : `${targetD + 1}日目`;
                                errors.push(`【${sName}】${streak.length}連勤直後の${targetLabel}は2連休（休・有・特・リフ）が必要です（現在:「${nSym}」）。`);
                                if (targetD >= 0 && targetD < numDays) {
                                    addConflict(targetD, `${streak.length}連勤直後は2連休が必要です（現在:「${nSym}」）`);
                                }
                            }
                        }
                    }
                }
            });
        }

        // 4-2. ★ ユーザー指示 (ver.42.0): 「8時」は休み（公休・有休・特休・リフ・半休含む）から次の休みまでの連続勤務ブロック内に1回まで
        {
            const isBreakSymForH8 = (sym) => {
                if (!sym || sym === '-') return true;
                if (typeof isHolidaySymbol === 'function' && isHolidaySymbol(sym)) return true;
                if (typeof isHalfDuty === 'function' && isHalfDuty(sym)) return true;
                if (sym === '休' || sym === '有' || sym === '特' || sym === '特休' || sym === '慶弔' || sym.includes('リフ') || sym.includes('/')) return true;
                if (typeof isRefreshHolidaySymbol === 'function' && isRefreshHolidaySymbol(sym)) return true;
                return false;
            };
            let h8PositionsInBlock = [];
            const flushH8Block = () => {
                if (h8PositionsInBlock.length >= 2) {
                    const hasCurrentTermDay = h8PositionsInBlock.some(idx => idx >= pLen);
                    if (hasCurrentTermDay) {
                        const dateLabels = h8PositionsInBlock.map(idx => idx < pLen ? `前${pLen - idx}日` : formatDate(idx - pLen)).join('・');
                        errors.push(`【${sName}】休みから休みの間の連続勤務ブロック内に「8時」が${h8PositionsInBlock.length}回入っています（${dateLabels} / 要件: 1回まで）。`);
                        h8PositionsInBlock.forEach(idx => {
                            if (idx >= pLen) {
                                addConflict(idx - pLen, `休み〜休みの連続勤務ブロック内に「8時」が${h8PositionsInBlock.length}回（上限1回）`);
                            }
                        });
                    }
                }
                h8PositionsInBlock = [];
            };
            for (let idx = 0; idx < sequence.length; idx++) {
                const sym = sequence[idx];
                if (isBreakSymForH8(sym)) {
                    flushH8Block();
                } else if (sym === '8時') {
                    h8PositionsInBlock.push(idx);
                }
            }
            flushH8Block();
        }

        // 5. 週（日〜土）出勤制限チェック（出張・半休除き最大5出勤、allow6Consecがfalseのスタッフ）
        if (!allow6Consec) {
            const weekSpans = (typeof getSunToSatWeekSpans === 'function')
                ? getSunToSatWeekSpans(dates, numDays)
                : [];
            weekSpans.forEach((wSpan, wIdx) => {
                let weekWorkCount = 0;
                const workDaysInWeek = [];
                wSpan.forEach(d => {
                    const sym = getSym(d);
                    const isWork = (typeof isWorkSymbol === 'function') ? isWorkSymbol(sym) : (sym === '○' || sym === '早' || sym === '遅' || sym === 'E' || sym === '8時');
                    const isHalf = (typeof isHalfDuty === 'function') ? isHalfDuty(sym) : (sym.includes('/'));
                    if (sym && isWork && sym !== '張' && sym !== '出張' && !isHalf) {
                        weekWorkCount++;
                        workDaysInWeek.push(d);
                    }
                });
                if (weekWorkCount > 5) {
                    const sDay = formatDate(wSpan[0]);
                    const eDay = formatDate(wSpan[wSpan.length - 1]);
                    errors.push(`【${sName}】第${wIdx + 1}週（${sDay}〜${eDay}の日〜土）に出勤が${weekWorkCount}日あります（週休2日が必要です。出張・半休を除く）。`);
                    workDaysInWeek.forEach(d => {
                        addConflict(d, `第${wIdx + 1}週（日〜土）に出勤${weekWorkCount}日（週休2日違反）`);
                    });
                }
            });
        }

        return { dayConflicts, errors };
    }

function renderMasterIntegrationView() {
        // ★ 選択中のタームを各病棟ナビリンクに常時即時反映！
        if (typeof updateMasterNavLinks === 'function') {
            const termSel = document.getElementById('masterTermSelect') || document.getElementById('termSelect');
            const curDate = (termSel && termSel.value) ? termSel.value : (currentWorkingStartDate || '2026-04-01');
            updateMasterNavLinks(curDate);
        }
        const checkThead = document.getElementById('checkTableHead');
        const checkTbody = document.getElementById('checkTableBody');
        const checkTfoot = document.getElementById('checkTableFoot');
        if (!checkTbody) return;

        const termSel = document.getElementById('masterTermSelect') || document.getElementById('termSelect');
        const curStartDate = (termSel && termSel.value) ? termSel.value : (document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01');
        const term = getTermInfo(curStartDate);
        const numDays = term.dates.length;

        const checkTitle = document.getElementById('checkTitleDisplay');
        if (checkTitle) {
            checkTitle.textContent = `🏢 ${term.title}（全フロア統合サマリー＆勤務詳細集約）`;
        }
        const endDisplay = document.getElementById('termEndDateDisplay');
        if (endDisplay && term && term.last) {
            const lastY = term.last.dateObj.getFullYear();
            const lastM = String(term.last.m).padStart(2, '0');
            const lastD = String(term.last.day).padStart(2, '0');
            endDisplay.textContent = `${lastY}-${lastM}-${lastD}`;
        }
        const badge = document.getElementById('termTitleBadge');
        if (badge && term) badge.textContent = term.badgeText;
        const daysBadge = document.getElementById('termDaysBadge');
        if (daysBadge) daysBadge.textContent = `${numDays}日間`;


        const floorConfigs = [
            { id: '1f', floorKey: '1F', label: '1階', bg: '#f0f8ff', headerBg: '#e0f2fe', border: '#bae6fd', badgeColor: '#0369a1' },
            { id: '2f', floorKey: '2F', label: '2階', bg: '#fff8f0', headerBg: '#ffedd5', border: '#fed7aa', badgeColor: '#c2410c' },
            { id: '3f', floorKey: '3F', label: '3階', bg: '#ecfdf5', headerBg: '#a7f3d0', border: '#34d399', badgeColor: '#065f46' },
            { id: 'south', floorKey: '南', label: '南', bg: '#faf5ff', headerBg: '#f3e8ff', border: '#e9d5ff', badgeColor: '#7e22ce' }
        ];

        // 全フロア合算集計用配列
        const grandTotal = new Array(numDays).fill(0);
        const grandReal = new Array(numDays).fill(0);
        const grandFloorOffsets = new Array(numDays).fill(0);
        const grandEarly = new Array(numDays).fill(0);
        const grandLate = new Array(numDays).fill(0);
        const grandEve = new Array(numDays).fill(0);
        const grandH8 = new Array(numDays).fill(0);

        // ★ ver.40.6: マスターテーブル補正（shift_schedule_master_global_offsets_...）を読み込み
        const masterGlobalOffsets = new Array(numDays).fill(0);
        try {
            const rawGlobal = localStorage.getItem(`shift_schedule_master_global_offsets_${curStartDate}`);
            if (rawGlobal) {
                const gObj = JSON.parse(rawGlobal);
                if (Array.isArray(gObj.offsets)) {
                    for (let d = 0; d < numDays; d++) {
                        masterGlobalOffsets[d] = Number(gObj.offsets[d]) || 0;
                    }
                }
            }
        } catch (e) {}

        // ★ マスターテーブル「勤務分析・平準化ダッシュボード」用の全フロアスタッフ統計集計用
        const allMasterStaffStats = [];
        const allMasterErrors = []; // ★ ユーザー指示: マスターテーブルリアルタイム制約違反エラー集約
        const allRefSyms = ['上1', '上2', '上3', '上4', '上5', '下1', '下2', '下3'];
        const masterRefBreakdownMap = {};
        allRefSyms.forEach(sym => {
            masterRefBreakdownMap[sym] = { symbol: sym, days: 0, staffSet: new Set() };
        });

        // 1. 各階およびSTの保存データをLocalStorageから読み込み
        const floorDataMap = {};
        floorConfigs.forEach(fc => {
            try {
                const raw = localStorage.getItem(`shift_schedule_${fc.id}_term_${curStartDate}`);
                floorDataMap[fc.id] = raw ? JSON.parse(raw) : null;
            } catch (e) {
                floorDataMap[fc.id] = null;
            }
        });

        let stData = null;
        try {
            const rawSt = localStorage.getItem(`shift_schedule_st_term_${curStartDate}`);
            if (rawSt) stData = JSON.parse(rawSt);
        } catch (e) {}

        let lifeData = null;
        try {
            const rawLife = localStorage.getItem(`shift_schedule_life_term_${curStartDate}`);
            if (rawLife) lifeData = JSON.parse(rawLife);
        } catch (e) {}

        let lifeMaster = null;
        try {
            const rawLifeMaster = localStorage.getItem('shift_schedule_life_staff_master');
            if (rawLifeMaster) lifeMaster = JSON.parse(rawLifeMaster);
        } catch (e) {}

        // ★ 生活期のハ応援データ（フロア別: 1f→ハ1, 2f→ハ2, 3f→ハ3, south→ハ南）
        const lifeHaDataMap = { '1f': new Array(numDays).fill(0), '2f': new Array(numDays).fill(0), '3f': new Array(numDays).fill(0), 'south': new Array(numDays).fill(0) };
        const baseLifeStaff = (lifeData && Array.isArray(lifeData.staffList)) ? lifeData.staffList : (Array.isArray(lifeMaster) ? lifeMaster : []);

        if (Array.isArray(lifeMaster)) {
            lifeMaster.forEach((ms, idx) => {
                if (baseLifeStaff[idx]) {
                    if (ms.haSection !== undefined) baseLifeStaff[idx].haSection = ms.haSection;
                    if (ms.isUnused !== undefined) baseLifeStaff[idx].isUnused = ms.isUnused;
                }
            });
        }

        const haFloorDefs = [
            { flId: '1f', target: 'ハ1', isWeekendOff: true },
            { flId: '2f', target: 'ハ2', isWeekendOff: true },
            { flId: '3f', target: 'ハ3', isWeekendOff: false },
            { flId: 'south', target: 'ハ4', isWeekendOff: false }
        ];

        haFloorDefs.forEach(def => {
            let staffFound = false;
            baseLifeStaff.forEach((st, idx) => {
                if (st.isUnused || st.isZeroCount) return;
                const matches = (st.haSection === def.target || (def.target === 'ハ4' && st.haSection === 'ハ南'));
                if (!matches) return;
                staffFound = true;
                const gridRow = (lifeData && lifeData.outputGrid && lifeData.outputGrid[idx]) ? lifeData.outputGrid[idx] : null;
                for (let d = 0; d < numDays; d++) {
                    const c = gridRow ? gridRow[d] : null;
                    let sym = '';
                    if (c !== null && c !== undefined) {
                        sym = (typeof c === 'object') ? (c.symbol !== undefined ? c.symbol : '') : (c || '');
                    } else if (st.days && st.days[d]) {
                        sym = st.days[d];
                    }
                    if (isWorkSymbol(sym) && sym !== '研' && sym !== '張') {
                        lifeHaDataMap[def.flId][d] += 0.5; // ★ 生活期ハ応援スタッフが出勤している日は病棟実数に0.5加算！
                    } else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') {
                        lifeHaDataMap[def.flId][d] += 0.25;
                    }
                }
            });
            // ★ ユーザー指示: まだ組んでいない時は勝手なハーフマン加算を行わず正確に0にする（フォールバック加算完全撤廃）
        });

        // checkThead / checkTfoot のクリア（全フロア統合テーブルはtbody内で自律完結）
        if (checkThead) checkThead.innerHTML = '';
        if (checkTfoot) checkTfoot.innerHTML = '';

        let html = '';

        floorConfigs.forEach((fc, fIdx) => {
            const fData = floorDataMap[fc.id];
            const rawStaffList = (fData && Array.isArray(fData.staffList)) ? fData.staffList : [];
            // ★ 生活期テーブルのセクション（訪問、通所、Cl1、Cl2、管理）はマスターテーブルに記載しない
            const fStaffList = rawStaffList.filter(s => {
                const sec = s.lifeSection || s.section || '';
                return !['訪問', '通所', 'Cl1', 'Cl2', '管理'].includes(sec);
            });
            const fGrid = (fData && Array.isArray(fData.outputGrid)) ? fData.outputGrid : null;
            const fOffsets = (fData && Array.isArray(fData.dayOffsets)) ? fData.dayOffsets : createDefaultDayOffsets(term.dates);

            // 所属STスタッフの抽出（生活期スタッフ除外）
            const floorStStaff = [];
            const floorStGrid = [];
            if (stData && Array.isArray(stData.staffList)) {
                stData.staffList.forEach((st, sIdx) => {
                    const sec = st.lifeSection || st.section || '';
                    if (['訪問', '通所', 'Cl1', 'Cl2', '管理'].includes(sec)) return;
                    if (!st.isUnused && (st.floor === fc.floorKey || (st.floor && st.floor.includes(fc.floorKey)))) {
                        floorStStaff.push(st);
                        if (stData.outputGrid && stData.outputGrid[sIdx]) {
                            floorStGrid.push(stData.outputGrid[sIdx]);
                        } else {
                            floorStGrid.push(st.days || new Array(numDays).fill(''));
                        }
                    }
                });
            }

            // ★ 添付1・2準拠: 定数およびセクション名称定義
            const isSouthFloor = (fc.id === 'south');
            const targetEarly = isSouthFloor ? 2 : 3;
            const targetLate = isSouthFloor ? 2 : 1;
            const targetEve = 2;
            const targetH8 = 1;
            const secPta = isSouthFloor ? 'PT 2' : 'PT A';
            const secOta = isSouthFloor ? 'OT 2' : 'OT A';
            const secPtb = isSouthFloor ? 'PT 3' : 'PT B';
            const secOtb = isSouthFloor ? 'OT 3' : 'OT B';

            // ★ 詳細行群（並び順: PTA → PTB → OTA → OTB → 一般 → ST → ハーフマン）の先行構築
            const orderedStaffList = [];
            const sections = ['PT A', 'PT B', 'OT A', 'OT B'];

            sections.forEach(sec => {
                fStaffList.forEach((s, sIdx) => {
                    if (!s.isUnused && s.section === sec) {
                        const row = [];
                        const rawRow = (fGrid && fGrid[sIdx]) ? fGrid[sIdx] : null;
                        for (let d = 0; d < numDays; d++) {
                            const c = rawRow ? rawRow[d] : null;
                            let sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                            if (!sym && s.days && s.days[d]) sym = s.days[d]; // ★ 1階で入力された○等の希望を確実に復元！
                            const isFixed = (c && typeof c === 'object') ? !!c.isFixed : false;
                            row.push({ symbol: sym, isFixed: isFixed });
                        }
                        orderedStaffList.push({ staff: s, sec: sec, gridRow: row, isST: false });
                    }
                });
            });

            // セクション未設定のその他スタッフ
            fStaffList.forEach((s, sIdx) => {
                if (!s.isUnused && !sections.includes(s.section)) {
                    const row = [];
                    const rawRow = (fGrid && fGrid[sIdx]) ? fGrid[sIdx] : null;
                    for (let d = 0; d < numDays; d++) {
                        const c = rawRow ? rawRow[d] : null;
                        let sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                        if (!sym && s.days && s.days[d]) sym = s.days[d];
                        const isFixed = (c && typeof c === 'object') ? !!c.isFixed : false;
                        row.push({ symbol: sym, isFixed: isFixed });
                    }
                    orderedStaffList.push({ staff: s, sec: s.section || '一般', gridRow: row, isST: false });
                }
            });

            // STスタッフ
            floorStStaff.forEach((st, si) => {
                const row = [];
                const rawRow = floorStGrid[si] || null;
                for (let d = 0; d < numDays; d++) {
                    const c = rawRow ? rawRow[d] : null;
                    let sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                    if (!sym && st.days && st.days[d]) sym = st.days[d];
                    const isFixed = (c && typeof c === 'object') ? !!c.isFixed : false;
                    row.push({ symbol: sym, isFixed: isFixed });
                }
                orderedStaffList.push({ staff: st, sec: 'ST', gridRow: row, isST: true });
            });

            // ハーフマン（生活期ハ応援）
            const haDef = haFloorDefs.find(d => d.flId === fc.id);
            if (haDef) {
                let haStaffFound = false;
                baseLifeStaff.forEach((st, idx) => {
                    if (st.isUnused || st.isZeroCount) return;
                    const matches = (st.haSection === haDef.target || (haDef.target === 'ハ4' && st.haSection === 'ハ南'));
                    if (!matches) return;
                    haStaffFound = true;
                    const rawRow = (lifeData && lifeData.outputGrid && lifeData.outputGrid[idx]) ? lifeData.outputGrid[idx] : null;
                    const row = [];
                    for (let d = 0; d < numDays; d++) {
                        let cellVal = rawRow ? rawRow[d] : null;
                        let sym = '';
                        if (cellVal !== null && cellVal !== undefined) {
                            sym = (typeof cellVal === 'object') ? (cellVal.symbol !== undefined ? cellVal.symbol : '') : (cellVal || '');
                        } else if (st.days && st.days[d]) {
                            sym = st.days[d];
                        }
                        const isFixed = (cellVal && typeof cellVal === 'object') ? !!cellVal.isFixed : false;
                        row.push({ symbol: sym, isFixed: isFixed });
                    }
                    orderedStaffList.push({
                        staff: st,
                        sec: 'ﾊｰﾌﾏﾝ',
                        gridRow: row,
                        isST: false,
                        isHa: true,
                        lifeStaffIdx: idx
                    });
                });
                if (!haStaffFound && lifeData && lifeData.outputGrid && lifeData.outputGrid.length > 0) {
                    const dummyStaff = {
                        id: (haDef.target === 'ハ1' ? 41 : (haDef.target === 'ハ2' ? 42 : (haDef.target === 'ハ3' ? 43 : 44))),
                        name: `ハーフマン (${haDef.target})`,
                        haSection: haDef.target
                    };
                    const row = [];
                    for (let d = 0; d < numDays; d++) {
                        row.push({ symbol: '', isFixed: false });
                    }
                    orderedStaffList.push({
                        staff: dummyStaff,
                        sec: 'ﾊｰﾌﾏﾝ',
                        gridRow: row,
                        isST: false,
                        isHa: true,
                        lifeStaffIdx: -1
                    });
                }
            }

            // 日別集計（±補正, 出勤人数合計, 実数合計, 早, 遅, E, 8時, 各セクション実数）の一元集計
            const dailyOffsets = [];
            const dailyReal = [];
            const dailyTotal = [];
            const dailyEarly = new Array(numDays).fill(0);
            const dailyLate = new Array(numDays).fill(0);
            const dailyEve = new Array(numDays).fill(0);
            const dailyH8 = new Array(numDays).fill(0);
            const dailyPta = new Array(numDays).fill(0);
            const dailyOta = new Array(numDays).fill(0);
            const dailyPtb = new Array(numDays).fill(0);
            const dailyOtb = new Array(numDays).fill(0);
            const dailyStWork = new Array(numDays).fill(0);
            const dailyHaWork = new Array(numDays).fill(0);
            const dailyFloorRealWork = new Array(numDays).fill(0);
            const dailyFloorHeadCount = new Array(numDays).fill(0);

            for (let d = 0; d < numDays; d++) {
                const offset = (fOffsets && fOffsets[d] !== undefined) ? fOffsets[d] : 0;
                dailyOffsets.push(offset);

                orderedStaffList.forEach(item => {
                    const s = item.staff;
                    if (s.isUnused || s.isLongLeave) return;
                    const c = item.gridRow ? item.gridRow[d] : null;
                    const sym = (c && typeof c === 'object') ? (c.symbol || '') : (c || '');
                    if (!sym) return;

                    if (item.isHa) {
                        // ★ ver.40.6: ハーフマン（生活期からの応援）は各階テーブルと完全一致させ、実数(0.5/半休0.25)のみ加算（病棟出勤人数合計には加算しない）
                        if (isWorkSymbol(sym) && sym !== '研' && sym !== '張' && sym !== '出' && sym !== '出張') {
                            dailyHaWork[d] += 0.5;
                            dailyFloorRealWork[d] += 0.5;
                        } else if (isHalfDuty(sym)) {
                            dailyHaWork[d] += 0.25;
                            dailyFloorRealWork[d] += 0.25;
                        }
                    } else {
                        const isHalfStaff = !!s.isHalf;
                        const wVal = s.isZeroCount ? 0 : (isHalfStaff ? 0.5 : 1.0);
                        const headHalf = isHalfStaff ? 0.25 : 0.5;

                        if (sym === '早') {
                            dailyEarly[d]++;
                            dailyFloorRealWork[d] += wVal;
                            dailyFloorHeadCount[d] += 1;
                        } else if (sym === '遅') {
                            dailyLate[d]++;
                            dailyFloorRealWork[d] += wVal;
                            dailyFloorHeadCount[d] += 1;
                        } else if (sym === 'E') {
                            dailyEve[d]++;
                            dailyFloorRealWork[d] += wVal;
                            dailyFloorHeadCount[d] += 1;
                        } else if (sym === '8時') {
                            dailyH8[d]++;
                            dailyFloorRealWork[d] += wVal;
                            dailyFloorHeadCount[d] += 1;
                        } else if (isWorkSymbol(sym) && sym !== '研' && sym !== '張' && sym !== '出' && sym !== '出張') {
                            dailyFloorRealWork[d] += wVal;
                            dailyFloorHeadCount[d] += 1;
                        } else if (isHalfDuty(sym)) {
                            dailyFloorRealWork[d] += (s.isZeroCount ? 0 : (isHalfStaff ? 0.25 : 0.5));
                            dailyFloorHeadCount[d] += headHalf;
                        }

                        if (isWorkSymbol(sym) && sym !== '研' && sym !== '張' && sym !== '出' && sym !== '出張') {
                            if (item.isST) dailyStWork[d] += wVal;
                            else if (item.sec === secPta) dailyPta[d] += wVal;
                            else if (item.sec === secOta) dailyOta[d] += wVal;
                            else if (item.sec === secPtb) dailyPtb[d] += wVal;
                            else if (item.sec === secOtb) dailyOtb[d] += wVal;
                        }
                    }
                });

                // ★ ver.40.6: 各階テーブル単体と100%完全一致させる計算式
                // ・出勤人数合計: 実際の出勤人数そのまま（補正の二重加算は行わない）
                // ・実数合計: 実際の出勤実働からプラス補正分を差し引く（案B・各階テーブルと同一）
                const rawReal = Number(dailyFloorRealWork[d].toFixed(2));
                const rCount = Number(((offset > 0) ? Math.max(0, rawReal - offset) : rawReal).toFixed(2));
                const hCount = Number(dailyFloorHeadCount[d].toFixed(2));
                dailyReal.push(rCount);
                dailyTotal.push(hCount);

                grandFloorOffsets[d] = Math.round((grandFloorOffsets[d] + offset) * 10) / 10;
                grandTotal[d] = Number((grandTotal[d] + hCount).toFixed(2));
                grandReal[d] = Number((grandReal[d] + rCount).toFixed(2));
                grandEarly[d] += dailyEarly[d];
                grandLate[d] += dailyLate[d];
                grandEve[d] += dailyEve[d];
                grandH8[d] += dailyH8[d];
            }

            // テーブルヘッダー1: 日付ヘッダー（最右端まで太い横罫線を引く: border-top: 4px solid #334155 !important;）
            html += `<tr class="floor-boundary-row" style="background:${fc.headerBg}; font-weight:700;">
                <th class="sticky-col-1" style="background:${fc.headerBg}; color:${fc.badgeColor}; width:44px; min-width:44px; max-width:44px; text-align:center; padding:2px; border-right:1px solid ${fc.border}; border-top: 4px solid #334155 !important;">階</th>
                <th class="sticky-col-2" style="background:${fc.headerBg}; color:#1e293b; width:125px; min-width:125px; max-width:125px; text-align:left; padding:2px 4px; border-right:2px solid #475569; border-top: 4px solid #334155 !important;">項目</th>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const thickCls = getDayBorderClass(d);
                html += `<th class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${fc.headerBg}; font-size:0.78rem; padding:4px 2px; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; text-align:center; white-space:nowrap;">${di.m}/${di.day}</th>`;
            }
            html += `
                <th title="出勤日数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">出勤</th>
                <th title="公休日数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">公休</th>
                <th title="有給休暇日数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem; font-weight:800;">有休</th>
                <th title="リフレッシュ休暇日数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">リフ</th>
                <th title="早番回数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">早</th>
                <th title="遅番回数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">遅</th>
                <th title="イブニング回数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">E</th>
                <th title="8時開始回数" style="background:${fc.headerBg}; color:#1e293b; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">8時</th>
                <th class="remarks-header" style="background:${fc.headerBg}; color:${fc.badgeColor}; min-width:220px; max-width:none; white-space:nowrap; font-size:0.8rem; text-align:center; border-bottom:1px solid ${fc.border}; border-top: 4px solid #334155 !important;">備考（メモ）</th>
            </tr>`;

            // テーブルヘッダー2: 曜日ヘッダー
            html += `<tr style="background:${fc.headerBg}; font-weight:700;">
                <th class="sticky-col-1" style="background:${fc.headerBg}; border-right:1px solid ${fc.border}; width:44px; min-width:44px; max-width:44px;"></th>
                <th class="sticky-col-2" style="background:${fc.headerBg}; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;"></th>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const thickCls = getDayBorderClass(d);
                const wColor = di.wIdx === 5 ? '#2563eb' : ((di.wIdx === 6 || di.isHoliday) ? '#dc2626' : '#334155');
                const wBg = di.wIdx === 5 ? '#eff6ff' : ((di.wIdx === 6 || di.isHoliday) ? '#fef2f2' : fc.headerBg);
                html += `<th class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${wBg}; color:${wColor}; font-size:0.8rem; padding:2px; border-bottom:1px solid ${fc.border}; text-align:center;">${di.weekday}</th>`;
            }
            html += `<th colspan="9" style="background:${fc.headerBg}; border-bottom:1px solid ${fc.border};"></th></tr>`;

            // サマリー行1: ±補正 (5行目相当)
            html += `<tr style="background:${fc.bg}; font-weight:700;">
                <td class="sticky-col-1" rowspan="9" style="background:${fc.headerBg}; color:${fc.badgeColor}; font-size:0.95rem; font-weight:800; vertical-align:middle; text-align:center; border-right:1px solid ${fc.border}; width:44px; min-width:44px; max-width:44px;">${fc.label}</td>
                <td class="sticky-col-2" style="background:${fc.bg}; color:#1e293b; border-right:2px solid #475569; font-weight:700; width:125px; min-width:125px; max-width:125px;">±補正</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const off = dailyOffsets[d];
                const offText = off > 0 ? `+${off}` : `${off}`;
                const offColor = off > 0 ? '#15803d' : (off < 0 ? '#dc2626' : '#64748b');
                html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${fc.bg}; color:${offColor}; font-weight:700; border-bottom:1px solid ${fc.border}; text-align:center;">${offText}</td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            // サマリー行2: 出勤人数合計 (6行目相当) ★ご要望: 集計はグレー背景に！
            html += `<tr style="background:#f1f5f9; font-weight:700;">
                <td class="sticky-col-2" style="background:#f1f5f9; color:#0f172a; border-right:2px solid #475569; font-weight:800; width:125px; min-width:125px; max-width:125px;">出勤人数合計</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:#f1f5f9; color:#0f172a; font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${dailyTotal[d]}</td>`;
            }
            html += `<td colspan="9" style="background:#f1f5f9;"></td></tr>`;

            // サマリー行3: 実数合計 (7行目相当) ★ご要望: 集計はグレー背景に！
            html += `<tr style="background:#e2e8f0; font-weight:700;">
                <td class="sticky-col-2" style="background:#e2e8f0; color:#0369a1; border-right:2px solid #475569; font-weight:800; width:125px; min-width:125px; max-width:125px;">実数合計</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:#e2e8f0; color:#0369a1; font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${dailyReal[d]}</td>`;
            }
            html += `<td colspan="9" style="background:#e2e8f0;"></td></tr>`;

            // サマリー行3.5: 週間実数合計 (ver.43.0: 日〜土セル結合)
            html += `<tr class="weekly-real-sum-row" style="background:#e0f2fe; font-weight:700;">
                <td class="sticky-col-2" style="background:#bae6fd; color:#0369a1; border-right:2px solid #475569; font-weight:800; width:125px; min-width:125px; max-width:125px;">週間実数合計</td>
                ${buildWeeklyRealSumCellsHtml(dailyReal, term.dates, numDays, { bg: '#e0f2fe', color: '#0369a1' })}
                <td colspan="9" style="background:#e0f2fe;"></td></tr>`;

            // サマリー行4: 早 (8行目相当)
            html += `<tr style="background:${fc.bg}; font-weight:600;">
                <td class="sticky-col-2" style="background:${fc.bg}; color:#1e293b; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;">早</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const cnt = dailyEarly[d];
                const isConflict = (cnt !== targetEarly);
                const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${fc.bg}; color:#ea580c;`;
                const titleStr = isConflict ? `title="⚠️ 定数エラー: ${cnt}名（定数: ${targetEarly}名）"` : '';
                html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:700; border-bottom:1px solid ${fc.border}; text-align:center;">${cnt}</td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            // サマリー行5: 遅 (9行目相当)
            html += `<tr style="background:${fc.bg}; font-weight:600;">
                <td class="sticky-col-2" style="background:${fc.bg}; color:#1e293b; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;">遅</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const cnt = dailyLate[d];
                const isConflict = (cnt !== targetLate);
                const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${fc.bg}; color:#0284c7;`;
                const titleStr = isConflict ? `title="⚠️ 定数エラー: ${cnt}名（定数: ${targetLate}名）"` : '';
                html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:700; border-bottom:1px solid ${fc.border}; text-align:center;">${cnt}</td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            // サマリー行6: E (10行目相当)
            html += `<tr style="background:${fc.bg}; font-weight:600;">
                <td class="sticky-col-2" style="background:${fc.bg}; color:#1e293b; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;">E</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const cnt = dailyEve[d];
                const isConflict = (cnt !== targetEve);
                const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${fc.bg}; color:#7c3aed;`;
                const titleStr = isConflict ? `title="⚠️ 定数エラー: ${cnt}名（定数: ${targetEve}名）"` : '';
                html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:700; border-bottom:1px solid ${fc.border}; text-align:center;">${cnt}</td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            // サマリー行7: 8時 (11行目相当)
            html += `<tr style="background:${fc.bg}; font-weight:600;">
                <td class="sticky-col-2" style="background:${fc.bg}; color:#1e293b; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;">8時</td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const cnt = dailyH8[d];
                const isConflict = (cnt !== targetH8);
                const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${fc.bg}; color:#059669;`;
                const titleStr = isConflict ? `title="⚠️ 定数エラー: ${cnt}名（定数: ${targetH8}名）"` : '';
                html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:700; border-bottom:1px solid ${fc.border}; text-align:center;">${cnt}</td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            const isExp = masterExpandedFloors.has(fc.id);

            // サマリー行8: 「！表示する」トグルボタン行 (12行目相当)
            html += `<tr style="background:${fc.bg}; border-bottom: 2px solid ${fc.border};">
                <td class="sticky-col-2" style="background:${fc.bg}; border-right:2px solid #475569; padding:4px 6px; width:125px; min-width:125px; max-width:125px;">
                    <div style="display:flex; flex-direction:column; gap:4px;">
                        <button type="button" class="btn btn-outline toggle-master-floor-btn" data-floor="${fc.id}" style="width:100%; font-size:0.75rem; padding:2px 6px; font-weight:700; background:${isExp ? '#f1f5f9' : '#ffffff'}; color:${fc.badgeColor}; border-color:${fc.border}; box-shadow: 0 1px 2px rgba(0,0,0,0.05); cursor:pointer;">
                            ${isExp ? '▲折りたたむ' : '⚡表示する'}
                        </button>
                    </div>
                </td>`;
            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${fc.bg}; border-bottom:2px solid ${fc.border};"></td>`;
            }
            html += `<td colspan="9" style="background:${fc.bg};"></td></tr>`;

            if (orderedStaffList.length === 0) {
                html += `<tr class="master-detail-row master-detail-${fc.id}" style="display:${isExp ? 'table-row' : 'none'}; background:#ffffff;">
                    <td class="sticky-col-1" style="background:#f8fafc; color:#64748b; font-size:0.75rem; text-align:center; border-right:1px solid #cbd5e1;">-</td>
                    <td class="sticky-col-2" style="background:#ffffff; color:#94a3b8; font-size:0.8rem; text-align:left; border-right:2px solid #475569; padding-left:8px;">※${fc.label}のデータは未保存です（${fc.label}テーブルで保存すると集約表示されます）</td>
                    <td colspan="${numDays + 9}" style="background:#ffffff; color:#94a3b8; font-size:0.8rem; text-align:center; border-bottom:1px solid #e2e8f0;">-</td>
                </tr>`;
            }

            orderedStaffList.forEach((item, oIdx) => {
                const s = item.staff;
                const secBadgeBg = item.sec === 'PT A' ? '#e0e7ff' : (item.sec === 'PT B' ? '#ede9fe' : (item.sec === 'OT A' ? '#fae8ff' : (item.sec === 'OT B' ? '#fce7f3' : (item.isST ? '#fdf2f8' : (item.isHa ? '#d1fae5' : '#f1f5f9')))));
                const secBadgeColor = item.sec === 'PT A' ? '#3730a3' : (item.sec === 'PT B' ? '#5b21b6' : (item.sec === 'OT A' ? '#86198f' : (item.sec === 'OT B' ? '#9d174d' : (item.isST ? '#be185d' : (item.isHa ? '#065f46' : '#475569')))));
                const zebraCls = (oIdx % 2 === 1) ? ' staff-zebra-even' : '';

                html += `<tr class="master-detail-row master-detail-${fc.id}${zebraCls}" style="display:${isExp ? 'table-row' : 'none'}; background:#ffffff;">
                    <td class="sticky-col-1" style="background:${secBadgeBg}; color:${secBadgeColor}; font-size:0.75rem; font-weight:700; text-align:center; border-right:1px solid #cbd5e1;">${item.sec}</td>
                    <td class="sticky-col-2" style="background:#ffffff; font-weight:600; text-align:left; border-right:2px solid #475569; padding-left:8px;">${escapeHtmlText(s.name)}</td>`;

                // ★ 勤務の右端に「出勤・公休などのスタッフ毎の集計」を計算
                let sWork = 0, sOff = 0, sPaid = 0, sRef = 0, sEarly = 0, sLate = 0, sEve = 0, sH8 = 0;
                const isZero = !!(s.isZeroCount || s.isLongLeave || s.lifeSection === '管理' || s.lifeSection === 'Cl1');
                const isHalf = !!s.isHalf;

                // ★ ユーザー指示: マスターテーブルリアルタイム制約チェック実行
                const sRowSyms = [];
                for (let d = 0; d < numDays; d++) {
                    const c = item.gridRow ? item.gridRow[d] : null;
                    sRowSyms.push((c && typeof c === 'object') ? (c.symbol || '') : (c || ''));
                }
                const sCheck = evaluateStaffScheduleRow(s, sRowSyms, term.dates);
                if (sCheck.errors && sCheck.errors.length > 0) {
                    allMasterErrors.push(...sCheck.errors);
                }

                for (let d = 0; d < numDays; d++) {
                    const thickCls = getDayBorderClass(d);
                    const cell = item.gridRow ? item.gridRow[d] : null;
                    const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                    
                    if (sym) {
                        if (sym === '休') {
                            sOff++;
                        } else if (sym === '有' || sym === '特') {
                            sPaid++;
                        } else if (sym.includes('リフ') || sym.startsWith('上') || sym.startsWith('下')) {
                            sRef++;
                            if (allRefSyms.includes(sym)) {
                                masterRefBreakdownMap[sym].days += 1.0;
                                masterRefBreakdownMap[sym].staffSet.add(s.id || s.name);
                            }
                        } else if (sym === '早' || sym === 'ハヤ') {
                            if (sym === '早') sEarly++;
                            if (!isZero) sWork += 1.0;
                        } else if (sym === '遅' || sym === 'オソ') {
                            if (sym === '遅') sLate++;
                            if (!isZero) sWork += 1.0;
                        } else if (sym === 'E' || sym === 'イブ') {
                            if (sym === 'E') sEve++;
                            if (!isZero) sWork += 1.0;
                        } else if (sym === '8時') {
                            sH8++;
                            if (!isZero) sWork += 1.0;
                        } else if (isWorkSymbol(sym)) {
                            if (!isZero) sWork += 1.0;
                        } else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○') {
                            if (!isZero) sWork += (isHalf ? 0.25 : 0.5);
                            if (sym.includes('休')) sOff += 0.5;
                            if (sym.includes('有')) sPaid += 0.5;
                        }
                    }

                    // ★ ご要望: 特殊勤務などに色が付いているが不要（白背景・通常文字、事前希望のみ赤字保持）
                    const originalWish = (s.days && s.days[d]) ? s.days[d] : '';
                    const isRef = isRefreshHolidaySymbol(sym) || isRefreshHolidaySymbol(originalWish);
                    const isCellFixed = !isRef && !!(
                        (originalWish !== '' && originalWish === sym) ||
                        (cell && typeof cell === 'object' && cell.isFixed && originalWish !== '')
                    );

                    const color = isCellFixed ? '#dc2626' : (isRef ? '#0f172a' : '#334155');
                    let specialCls = '';
                    if (sym === '早' || sym === 'ハヤ') specialCls = ' cell-special-early';
                    else if (sym === '遅') specialCls = ' cell-special-late';
                    else if (sym === 'E') specialCls = ' cell-special-eve';
                    else if (sym === '8時') specialCls = ' cell-special-h8';

                    // ★ ユーザー指示: 制約違反セル（連勤10や週休2日違反、特殊勤務翌日休違反等）に青い網掛け（.conflict-highlight）を適用
                    const hasConflict = !!(sCheck.dayConflicts && sCheck.dayConflicts[d] && sCheck.dayConflicts[d].length > 0);
                    const conflictCls = hasConflict ? ' conflict-highlight' : '';
                    const conflictReasons = hasConflict ? sCheck.dayConflicts[d].join(' / ') : '';
                    const conflictTitle = hasConflict ? `⚠️ 【制約違反】${conflictReasons}` : '';
                    const titleText = conflictTitle || (isCellFixed ? '🔒 事前固定希望枠（赤字・クリックで修正可能）' : 'システム自動配置（クリックで修正可能）');
                    const bgStyle = (hasConflict || sym === '早' || sym === 'ハヤ' || sym === '遅' || sym === 'E' || sym === '8時') ? '' : 'background:#ffffff;';

                    const fixedCls = isCellFixed ? 'fixed-cell' : (isRef ? 'auto-ref-cell' : 'auto-cell');

                    html += `<td class="${thickCls} ${fixedCls}${specialCls}${conflictCls} master-editable-cell col-day-fixed" data-sym="${sym}" data-floor="${fc.id}" data-is-st="${item.isST ? '1' : '0'}" data-is-ha="${item.isHa ? '1' : '0'}" data-ha-idx="${item.lifeStaffIdx !== undefined ? item.lifeStaffIdx : -1}" data-staff-id="${s.id || ''}" data-staff-name="${escapeHtmlText(s.name)}" data-day="${d}" data-conflict-reason="${escapeHtmlText(conflictReasons)}" title="${escapeHtmlText(titleText)}" style="width:52px; min-width:52px; max-width:52px; ${bgStyle} color:${color}; font-weight:700; border-bottom:1px solid #e2e8f0; text-align:center; cursor:pointer;">${sym}</td>`;
                }

                // ★ ユーザー指示: 公休を丸にするなどして公休数が8日以外になった場合、ブルー網掛けでエラー検知
                const isOffConflict = (!s.isUnused && !isZero && Number(sOff.toFixed(1)) !== 8);
                if (isOffConflict) {
                    allMasterErrors.push(`【${s.name}】公休日数が8日ではありません（現在:${Number(sOff.toFixed(1))}日 / 定数:8日）。`);
                }
                const offCls = isOffConflict ? 'conflict-highlight' : '';
                const offStyle = isOffConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#ffffff; color:#1e293b;';
                const offTitle = isOffConflict ? `title="⚠️ 公休が8日ではありません（現在:${Number(sOff.toFixed(1))}日 / 定数:8日）"` : 'title="公休8日"';

                html += `
                    <td class="stat-cell" style="font-weight:700; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sWork.toFixed(1))}</td>
                    <td class="stat-cell ${offCls}" ${offTitle} style="font-weight:700; text-align:center; ${offStyle} border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sOff.toFixed(1))}</td>
                    <td class="stat-cell" style="font-weight:800; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sPaid.toFixed(1))}</td>
                    <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sRef.toFixed(1))}</td>
                    <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${sEarly}</td>
                    <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${item.isST ? '-' : sLate}</td>
                    <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${item.isST ? '-' : sEve}</td>
                    <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${item.isST ? '-' : sH8}</td>
                    <td class="remarks-cell" style="background:#ffffff; color:#475569; font-size:0.78rem; text-align:left; padding:2px 8px; border-bottom:1px solid #e2e8f0; white-space:nowrap; max-width:none;">${escapeHtmlText(s.remarks || '')}</td>
                </tr>`;

                allMasterStaffStats.push({
                    staff: s,
                    isUnused: false,
                    paidDays: sPaid,
                    refDays: sRef,
                    early: sEarly,
                    late: sLate,
                    eve: sEve,
                    h8: sH8
                });
            });

            // ★ 添付1・2準拠: 最下端STの下に当該フロアの集計部分を表示（展開時連動）！
            // 集計フッター行のリスト定義（先頭で計算した集計配列と100%完全連動）
            const floorFooterRows = [
                { label: '出勤人数合計', vals: dailyTotal, color: '#0f172a', bg: '#f1f5f9', bold: true },
                { label: '実数合計', vals: dailyReal, color: '#0369a1', bg: '#e2e8f0', bold: true },
                { label: `${secPta} 実数`, vals: dailyPta, color: '#ea580c', bg: '#fffaf5', bold: false },
                { label: `${secOta} 実数`, vals: dailyOta, color: '#ea580c', bg: '#fffaf5', bold: false },
                { label: `${secPtb} 実数`, vals: dailyPtb, color: '#1d4ed8', bg: '#f5f8ff', bold: false },
                { label: `${secOtb} 実数`, vals: dailyOtb, color: '#1d4ed8', bg: '#f5f8ff', bold: false },
                { label: 'ST 実数', vals: dailyStWork, color: '#db2777', bg: '#fdf2f8', bold: false },
                { label: 'ﾊｰﾌﾏﾝ実数', vals: dailyHaWork, color: '#059669', bg: '#f0fdf4', bold: false },
                { label: '早番', vals: dailyEarly, color: '#ea580c', bg: '#fff7ed', bold: true },
                { label: '遅番', vals: dailyLate, color: '#0284c7', bg: '#f0f9ff', bold: true },
                { label: 'E', vals: dailyEve, color: '#7c3aed', bg: '#faf5ff', bold: true },
                { label: '8時', vals: dailyH8, color: '#059669', bg: '#f0fdf4', bold: true }
            ];

            floorFooterRows.forEach(fr => {
                const totalSum = fr.vals.reduce((a, b) => a + b, 0);
                const displayTotal = totalSum % 1 === 0 ? totalSum : totalSum.toFixed(1);
                html += `<tr class="master-detail-row master-detail-${fc.id}" style="display:${isExp ? 'table-row' : 'none'}; background:${fr.bg}; font-weight:${fr.bold ? '800' : '700'};">
                    <td class="sticky-col-1" style="background:${fr.bg}; color:${fr.color}; font-size:0.75rem; text-align:center; border-right:1px solid #cbd5e1;">集計</td>
                    <td class="sticky-col-2" style="background:${fr.bg}; color:${fr.color}; font-weight:${fr.bold ? '800' : '700'}; font-size:0.82rem; text-align:left; border-right:2px solid #475569; padding-left:8px;">${fr.label}</td>`;
                for (let d = 0; d < numDays; d++) {
                    const thickCls = getDayBorderClass(d);
                    const v = fr.vals[d];
                    const dispV = (v > 0) ? (v % 1 === 0 ? v : v.toFixed(1)) : (['早番', '遅番', 'E', '8時', '出勤人数合計', '実数合計'].includes(fr.label) ? v : '-');

                    // ★ ユーザー指示: 各階の特殊勤務（早・遅・E・8時）が集計で定数と異なればブルー網掛けでエラー検知！
                    let isConflict = false;
                    let conflictTitle = '';
                    if (fr.label === '早番') {
                        const target = (fc.id === 'south') ? 2 : 3;
                        if (v !== target) {
                            isConflict = true;
                            conflictTitle = `⚠️ ${fc.label}早番定数エラー: ${v}名（定数: ${target}名）`;
                        }
                    } else if (fr.label === '遅番') {
                        const target = (fc.id === 'south') ? 2 : 1;
                        if (v !== target) {
                            isConflict = true;
                            conflictTitle = `⚠️ ${fc.label}遅番定数エラー: ${v}名（定数: ${target}名）`;
                        }
                    } else if (fr.label === 'E') {
                        const target = 2;
                        if (v !== target) {
                            isConflict = true;
                            conflictTitle = `⚠️ ${fc.label}E定数エラー: ${v}名（定数: ${target}名）`;
                        }
                    } else if (fr.label === '8時') {
                        const target = 1;
                        if (v !== target) {
                            isConflict = true;
                            conflictTitle = `⚠️ ${fc.label}8時定数エラー: ${v}名（定数: ${target}名）`;
                        }
                    }

                    const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${fr.bg}; color:${fr.color};`;
                    const titleAttr = conflictTitle ? `title="${conflictTitle}"` : '';
                    const conflictCls = isConflict ? 'conflict-highlight' : '';

                    html += `<td class="${thickCls} ${conflictCls} col-day-fixed" ${titleAttr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} text-align:center; border-bottom:1px solid #cbd5e1; font-weight:${fr.bold ? '800' : '700'};">${dispV}</td>`;
                }
                html += `<td style="background:${fr.bg}; color:${fr.color}; font-weight:800; text-align:center; font-size:0.82rem;">${displayTotal}</td><td colspan="8" style="background:${fr.bg};"></td></tr>`;
            });

            // フロア間の仕切り余白行
            html += `<tr style="height:12px; background:#f8fafc;"><td colspan="${numDays + 11}" style="border:none; background:#f8fafc;"></td></tr>`;
        });

        // ==========================================
        // ★ ver.40.6: マスターテーブル全館「病棟集計」（7項目：最終補正合計＋出勤人数・実数・早・遅・E・8時）
        // ・(病棟)最終補正合計（各階補正の合計 ＋ マスターテーブル補正）
        // ・(病棟)出勤人数合計
        // ・(病棟)実数合計（各階補正＋マスターテーブル補正を加味）
        // ==========================================
        // 0. (病棟)最終補正合計
        html += `<tr style="background:#f0f9ff; font-weight:700; border-top: 3px solid #334155;">
            <th class="sticky-col-1" rowspan="8" style="background:#e2e8f0; color:#0f172a; font-size:1.05rem; font-weight:900; vertical-align:middle; text-align:center; border-right:1px solid #cbd5e1; width:44px; min-width:44px; max-width:44px; line-height:1.3;">
                <div style="writing-mode: vertical-rl; text-orientation: upright; letter-spacing: 3px; margin: 0 auto; display: inline-block;">病棟集計</div>
            </th>
            <td class="sticky-col-2" style="background:#f0f9ff; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)最終補正合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const flOff = grandFloorOffsets[d] || 0;
            const mOff = masterGlobalOffsets[d] || 0;
            const finalOff = Math.round((flOff + mOff) * 10) / 10;
            const offText = finalOff > 0 ? `+${finalOff}` : (finalOff < 0 ? `${finalOff}` : '±0');
            const offColor = finalOff > 0 ? '#1d4ed8' : (finalOff < 0 ? '#dc2626' : '#64748b');
            const offBg = finalOff > 0 ? '#dbeafe' : (finalOff < 0 ? '#fee2e2' : '#f8fafc');
            const tip = `各階補正合計: ${flOff > 0 ? '+' + flOff : flOff} / マスター補正: ${mOff > 0 ? '+' + mOff : mOff} → 最終補正: ${offText}`;
            html += `<td class="${thickCls} col-day-fixed" title="${tip}" style="width:52px; min-width:52px; max-width:52px; background:${offBg}; color:${offColor}; font-weight:800; font-size:0.88rem; border-bottom:1px solid #cbd5e1; text-align:center;">${offText}</td>`;
        }
        html += `<td colspan="9" style="background:#f0f9ff;"></td></tr>`;

        // 1. (病棟)出勤人数合計
        html += `<tr style="background:#f1f5f9; font-weight:700;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)出勤人数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:#f8fafc; color:#0f172a; font-weight:800; font-size:0.95rem; border-bottom:1px solid #cbd5e1; text-align:center;">${Number(grandTotal[d].toFixed(1))}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // 2. (病棟)実数合計（各階補正＋マスターテーブル補正を加味）
        const adjustedGrandRealArr = [];
        html += `<tr style="background:#f8fafc; font-weight:700;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)実数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const mOff = masterGlobalOffsets[d] || 0;
            const adjustedGrandReal = (mOff > 0) ? Math.max(0, grandReal[d] - mOff) : grandReal[d];
            adjustedGrandRealArr.push(Number(adjustedGrandReal.toFixed(1)));
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:#f8fafc; color:#0f172a; font-weight:800; font-size:0.95rem; border-bottom:1px solid #cbd5e1; text-align:center;">${Number(adjustedGrandReal.toFixed(1))}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // 2.5. (病棟)週間実数合計 (ver.43.0: 日〜土セル結合)
        html += `<tr class="weekly-real-sum-row" style="background:#e0f2fe; font-weight:700;">
            <td class="sticky-col-2" style="background:#bae6fd; color:#0369a1 !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)週間実数合計</td>
            ${buildWeeklyRealSumCellsHtml(adjustedGrandRealArr, term.dates, numDays, { bg: '#e0f2fe', color: '#0369a1' })}
            <td colspan="9" style="background:#e0f2fe;"></td></tr>`;

        // 3. (病棟)早（全館定数: 11名、背景:#fef08a, 文字色:#854d0e）
        html += `<tr style="background:#f8fafc; font-weight:700;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)早</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const cnt = grandEarly[d];
            const isConflict = (cnt !== 11);
            const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#fef08a; color:#854d0e;';
            const titleStr = isConflict ? `title="⚠️ 全館早番定数エラー: ${cnt}名（定数: 11名）"` : '';
            html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${cnt}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // 4. (病棟)遅（全館定数: 5名、背景:#a5f3fc, 文字色:#164e63）
        html += `<tr style="background:#f8fafc; font-weight:700;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)遅</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const cnt = grandLate[d];
            const isConflict = (cnt !== 5);
            const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#a5f3fc; color:#164e63;';
            const titleStr = isConflict ? `title="⚠️ 全館遅番定数エラー: ${cnt}名（定数: 5名）"` : '';
            html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${cnt}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // 5. (病棟)E（全館定数: 8名、背景:#fbcfe8, 文字色:#831843）
        html += `<tr style="background:#f8fafc; font-weight:700;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)E</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const cnt = grandEve[d];
            const isConflict = (cnt !== 8);
            const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#fbcfe8; color:#831843;';
            const titleStr = isConflict ? `title="⚠️ 全館E定数エラー: ${cnt}名（定数: 8名）"` : '';
            html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${cnt}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // 6. (病棟)8時（全館定数: 4名、背景:#dcfce7, 文字色:#166534）
        html += `<tr style="background:#f8fafc; font-weight:700; border-bottom:3px solid #334155;">
            <td class="sticky-col-2" style="background:#f8fafc; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">(病棟)8時</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const cnt = grandH8[d];
            const isConflict = (cnt !== 4);
            const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#dcfce7; color:#166534;';
            const titleStr = isConflict ? `title="⚠️ 全館8時定数エラー: ${cnt}名（定数: 4名）"` : '';
            html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:800; border-bottom:1px solid #cbd5e1; text-align:center;">${cnt}</td>`;
        }
        html += `<td colspan="9" style="background:#f8fafc;"></td></tr>`;

        // フロア間の仕切り余白行
        html += `<tr style="height:14px; background:#f8fafc;"><td colspan="${numDays + 11}" style="border:none; background:#f8fafc;"></td></tr>`;

        // ==========================================
        // ★ ユーザー指示: 生活期テーブル（集計の下に配置、他フロアと構造・UI統一）
        // 順序: 3階 → 南 → 集計 → 生活期
        // ・縦結合「生活期」セル（rowspan="6"）
        // ・サマリー6項目: 訪問出勤人数合計, 訪問実数合計, 通所出勤人数合計, 通所実数合計, 訪問8時, ⚡表示するボタン
        // ・表示するボタン位置: サマリー最下端行の sticky-col-2 に配置
        // ・項目フォント色: 黒（#0f172a）
        // ・人数集計: lifeMaster とスタッフプロパティ・名前から100%正確に集計
        // ==========================================
        const isLifeExp = masterExpandedFloors.has('life');
        const lifeFc = { id: 'life', label: '生活期', bg: '#f0fdfa', headerBg: '#ccfbf1', border: '#5eead4', badgeColor: '#0f766e' };

        // 生活期の最新スタッフデータとグリッドを正確に集約計算
        const lifeRawStaffList = (lifeData && Array.isArray(lifeData.staffList) && lifeData.staffList.length > 0) ? lifeData.staffList : (Array.isArray(lifeMaster) ? lifeMaster : []);
        const lifeGrid = (lifeData && Array.isArray(lifeData.outputGrid)) ? lifeData.outputGrid : [];

        // lifeMaster から属性（lifeSection, haSection, isZeroCount, isHalf, isUnused）を補正統合
        const lifeStaffList = lifeRawStaffList.map(st => {
            const copy = { ...st };
            const ms = (Array.isArray(lifeMaster)) ? lifeMaster.find(m => m.id === st.id || m.name === st.name) : null;
            if (ms) {
                if (!copy.lifeSection && ms.lifeSection) copy.lifeSection = ms.lifeSection;
                if (!copy.haSection && ms.haSection) copy.haSection = ms.haSection;
                if (copy.isZeroCount === undefined && ms.isZeroCount !== undefined) copy.isZeroCount = ms.isZeroCount;
                if (copy.isHalf === undefined && ms.isHalf !== undefined) copy.isHalf = ms.isHalf;
                if (copy.isUnused === undefined && ms.isUnused !== undefined) copy.isUnused = ms.isUnused;
            }
            // 名前からのフォールバック補正
            const name = copy.name || '';
            if (!copy.lifeSection) {
                if (name.includes('訪問')) copy.lifeSection = '訪問';
                else if (name.includes('通所')) copy.lifeSection = '通所';
                else if (name.includes('クラーク')) copy.lifeSection = 'Cl2';
                else if (name.includes('ハーフ')) copy.lifeSection = '通所';
            }
            if (!copy.haSection && name.includes('ハ')) {
                if (name.includes('南')) copy.haSection = 'ハ南';
                else if (name.includes('3')) copy.haSection = 'ハ3';
            }
            return copy;
        });

        const lifeVWorkCounts = new Array(numDays).fill(0);
        const lifeVRealCounts = new Array(numDays).fill(0);
        const lifeTWorkCounts = new Array(numDays).fill(0);
        const lifeTRealCounts = new Array(numDays).fill(0);
        const lifeH8Counts = new Array(numDays).fill(0);

        // ★ ver.40.8: 生活期テーブル上部集計・④集計データと100%同一の分類・記号・プラス補正ルールで集計
        lifeStaffList.forEach((st, sIdx) => {
            if (!st || st.isUnused) return;
            const row = (lifeGrid && lifeGrid[sIdx]) ? lifeGrid[sIdx] : (st.days || []);
            const sec = st.lifeSection || '';
            const isHa12 = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
            const isHa34 = (st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
            const isVisit = (sec !== '管理' && sec !== 'Cl1') && (sec === '訪問' || isHa12);
            const isTsusho = !isVisit && (sec !== '管理' && sec !== 'Cl1') && (sec === '通所' || sec === 'Cl2' || isHa34);
            if (!isVisit && !isTsusho) return;
            const factor = st.isZeroCount ? 0 : ((st.isHalf || isHa12 || isHa34) ? 0.5 : 1.0);

            for (let d = 0; d < numDays; d++) {
                const cell = row[d];
                const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                let w = 0;
                if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                if (w > 0) {
                    if (isVisit) { lifeVWorkCounts[d] += w; lifeVRealCounts[d] += w * factor; }
                    else if (isTsusho) { lifeTWorkCounts[d] += w; lifeTRealCounts[d] += w * factor; }
                }
                if (sym === '8時' && isVisit) {
                    lifeH8Counts[d]++;
                }
            }
        });
        // 生活期の訪問・通所プラス補正を実数から差し引く
        try {
            const rawLifeTerm = localStorage.getItem(`shift_schedule_life_term_${curStartDate}`);
            if (rawLifeTerm) {
                const ltObj = JSON.parse(rawLifeTerm);
                const vOffs = Array.isArray(ltObj.lifeVisitOffsets) ? ltObj.lifeVisitOffsets : [];
                const tOffs = Array.isArray(ltObj.lifeDaycareOffsets) ? ltObj.lifeDaycareOffsets : [];
                for (let d = 0; d < numDays; d++) {
                    const vo = Number(vOffs[d]) || 0;
                    const to = Number(tOffs[d]) || 0;
                    if (vo > 0) lifeVRealCounts[d] = Math.max(0, lifeVRealCounts[d] - vo);
                    if (to > 0) lifeTRealCounts[d] = Math.max(0, lifeTRealCounts[d] - to);
                }
            }
        } catch (e) {}
        for (let d = 0; d < numDays; d++) {
            lifeVWorkCounts[d] = Number(lifeVWorkCounts[d].toFixed(1));
            lifeVRealCounts[d] = Number(lifeVRealCounts[d].toFixed(1));
            lifeTWorkCounts[d] = Number(lifeTWorkCounts[d].toFixed(1));
            lifeTRealCounts[d] = Number(lifeTRealCounts[d].toFixed(1));
        }

        // 生活期 テーブルヘッダー1: 日付ヘッダー（他フロアと完全統一）
        html += `<tr class="floor-boundary-row" style="background:${lifeFc.headerBg}; font-weight:700;">
            <th class="sticky-col-1" style="background:${lifeFc.headerBg}; color:${lifeFc.badgeColor}; width:44px; min-width:44px; max-width:44px; text-align:center; padding:2px; border-right:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important;">階</th>
            <th class="sticky-col-2" style="background:${lifeFc.headerBg}; color:#1e293b; width:125px; min-width:125px; max-width:125px; text-align:left; padding:2px 4px; border-right:2px solid #475569; border-top: 4px solid #334155 !important;">項目</th>`;
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const thickCls = getDayBorderClass(d);
            html += `<th class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.headerBg}; font-size:0.78rem; padding:4px 2px; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; text-align:center; white-space:nowrap;">${di.m}/${di.day}</th>`;
        }
        html += `
            <th title="出勤日数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">出勤</th>
            <th title="公休日数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">公休</th>
            <th title="有給休暇日数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem; font-weight:800;">有休</th>
            <th title="リフレッシュ休暇日数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:38px; min-width:38px; text-align:center; font-size:0.75rem;">リフ</th>
            <th title="早番回数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">早</th>
            <th title="遅番回数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">遅</th>
            <th title="イブニング回数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">E</th>
            <th title="8時開始回数" style="background:${lifeFc.headerBg}; color:#1e293b; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important; width:32px; min-width:32px; text-align:center; font-size:0.75rem;">8時</th>
            <th class="remarks-header" style="background:${lifeFc.headerBg}; color:${lifeFc.badgeColor}; min-width:220px; max-width:none; white-space:nowrap; font-size:0.8rem; text-align:center; border-bottom:1px solid ${lifeFc.border}; border-top: 4px solid #334155 !important;">備考（メモ）</th>
        </tr>`;

        // 生活期 テーブルヘッダー2: 曜日ヘッダー
        html += `<tr style="background:${lifeFc.headerBg}; font-weight:700;">
            <th class="sticky-col-1" style="background:${lifeFc.headerBg}; border-right:1px solid ${lifeFc.border}; width:44px; min-width:44px; max-width:44px;"></th>
            <th class="sticky-col-2" style="background:${lifeFc.headerBg}; border-right:2px solid #475569; width:125px; min-width:125px; max-width:125px;"></th>`;
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const thickCls = getDayBorderClass(d);
            const wColor = di.wIdx === 5 ? '#2563eb' : ((di.wIdx === 6 || di.isHoliday) ? '#dc2626' : '#334155');
            const wBg = di.wIdx === 5 ? '#eff6ff' : ((di.wIdx === 6 || di.isHoliday) ? '#fef2f2' : lifeFc.headerBg);
            html += `<th class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${wBg}; color:${wColor}; font-size:0.8rem; padding:2px; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${di.weekday}</th>`;
        }
        html += `<th colspan="9" style="background:${lifeFc.headerBg}; border-bottom:1px solid ${lifeFc.border};"></th></tr>`;

        // 生活期 サマリー行1: 訪問出勤人数合計（sticky-col-1 に rowspan="8" で「生活期」を縦書き配置！）
        const lifeVWorkSum = lifeVWorkCounts.reduce((a, b) => a + b, 0);
        html += `<tr style="background:${lifeFc.bg}; font-weight:700;">
            <td class="sticky-col-1" rowspan="8" style="background:${lifeFc.headerBg}; color:${lifeFc.badgeColor}; font-size:1.05rem; font-weight:800; vertical-align:middle; text-align:center; border-right:1px solid ${lifeFc.border}; width:44px; min-width:44px; max-width:44px; line-height:1.3;">
                <div style="writing-mode: vertical-rl; text-orientation: upright; letter-spacing: 3px; margin: 0 auto; display: inline-block;">生活期</div>
            </td>
            <td class="sticky-col-2" style="background:${lifeFc.bg}; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">訪問出勤人数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.bg}; color:#0369a1; font-weight:800; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${lifeVWorkCounts[d]}</td>`;
        }
        html += `<td style="background:${lifeFc.bg}; color:#0369a1; font-weight:800; text-align:center; font-size:0.85rem;">${lifeVWorkSum}</td><td colspan="8" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期 サマリー行2: 訪問実数合計
        const lifeVRealSum = lifeVRealCounts.reduce((a, b) => a + b, 0);
        const dispVRealSum = (lifeVRealSum % 1 === 0) ? lifeVRealSum : lifeVRealSum.toFixed(1);
        html += `<tr style="background:${lifeFc.bg}; font-weight:700;">
            <td class="sticky-col-2" style="background:${lifeFc.bg}; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">訪問実数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const v = lifeVRealCounts[d];
            const dispV = (v > 0) ? (v % 1 === 0 ? v : v.toFixed(1)) : v;
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.bg}; color:#0284c7; font-weight:800; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${dispV}</td>`;
        }
        html += `<td style="background:${lifeFc.bg}; color:#0284c7; font-weight:800; text-align:center; font-size:0.85rem;">${dispVRealSum}</td><td colspan="8" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期 サマリー行2.5: 訪問 週間実数合計 (ver.43.0)
        html += `<tr class="weekly-real-sum-row" style="background:#e0f2fe; font-weight:700;">
            <td class="sticky-col-2" style="background:#bae6fd; color:#0369a1 !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">週間実数合計</td>
            ${buildWeeklyRealSumCellsHtml(lifeVRealCounts, term.dates, numDays, { bg: '#e0f2fe', color: '#0369a1' })}
            <td style="background:#e0f2fe; color:#0369a1; font-weight:800; text-align:center; font-size:0.85rem;">${dispVRealSum}</td><td colspan="8" style="background:#e0f2fe;"></td></tr>`;

        // 生活期 サマリー行3: 通所出勤人数合計
        const lifeTWorkSum = lifeTWorkCounts.reduce((a, b) => a + b, 0);
        html += `<tr style="background:${lifeFc.bg}; font-weight:700;">
            <td class="sticky-col-2" style="background:${lifeFc.bg}; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">通所出勤人数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.bg}; color:#854d0e; font-weight:800; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${lifeTWorkCounts[d]}</td>`;
        }
        html += `<td style="background:${lifeFc.bg}; color:#854d0e; font-weight:800; text-align:center; font-size:0.85rem;">${lifeTWorkSum}</td><td colspan="8" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期 サマリー行4: 通所実数合計
        const lifeTRealSum = lifeTRealCounts.reduce((a, b) => a + b, 0);
        const dispTRealSum = (lifeTRealSum % 1 === 0) ? lifeTRealSum : lifeTRealSum.toFixed(1);
        html += `<tr style="background:${lifeFc.bg}; font-weight:700;">
            <td class="sticky-col-2" style="background:${lifeFc.bg}; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">通所実数合計</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const v = lifeTRealCounts[d];
            const dispV = (v > 0) ? (v % 1 === 0 ? v : v.toFixed(1)) : v;
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.bg}; color:#b45309; font-weight:800; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${dispV}</td>`;
        }
        html += `<td style="background:${lifeFc.bg}; color:#b45309; font-weight:800; text-align:center; font-size:0.85rem;">${dispTRealSum}</td><td colspan="8" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期 サマリー行4.5: 通所 週間実数合計 (ver.43.0)
        html += `<tr class="weekly-real-sum-row" style="background:#fef3c7; font-weight:700;">
            <td class="sticky-col-2" style="background:#fde68a; color:#b45309 !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">週間実数合計</td>
            ${buildWeeklyRealSumCellsHtml(lifeTRealCounts, term.dates, numDays, { bg: '#fef3c7', color: '#b45309' })}
            <td style="background:#fef3c7; color:#b45309; font-weight:800; text-align:center; font-size:0.85rem;">${dispTRealSum}</td><td colspan="8" style="background:#fef3c7;"></td></tr>`;

        // 生活期 サマリー行5: 訪問8時
        const lifeH8Sum = lifeH8Counts.reduce((a, b) => a + b, 0);
        html += `<tr style="background:${lifeFc.bg}; font-weight:700;">
            <td class="sticky-col-2" style="background:${lifeFc.bg}; color:#0f172a !important; border-right:2px solid #475569; font-weight:800; font-size:0.85rem; width:125px; min-width:125px; max-width:125px; padding:2px 4px; white-space:nowrap;">訪問8時</td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            const di = term.dates[d];
            const isWeekend = di ? (di.wIdx === 5 || di.wIdx === 6) : ((d % 7 === 5) || (d % 7 === 6));
            const cnt = lifeH8Counts[d];
            const needH8 = isWeekend ? 0 : 1;
            const isConflict = (cnt !== needH8);
            const bgStyle = isConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : `background:${lifeFc.bg}; color:#059669;`;
            const titleStr = isConflict ? `title="⚠️ 訪問8時定数エラー: ${cnt}名（定数: ${needH8}名）"` : '';
            html += `<td class="${thickCls} col-day-fixed ${isConflict ? 'conflict-highlight' : ''}" ${titleStr} style="width:52px; min-width:52px; max-width:52px; ${bgStyle} font-weight:800; border-bottom:1px solid ${lifeFc.border}; text-align:center;">${cnt}</td>`;
        }
        html += `<td style="background:${lifeFc.bg}; color:#059669; font-weight:800; text-align:center; font-size:0.85rem;">${lifeH8Sum}</td><td colspan="8" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期 サマリー行6: 「⚡表示する」トグルボタン行（他フロアと完全統一して sticky-col-2 に配置！）
        html += `<tr style="background:${lifeFc.bg}; border-bottom: 2px solid ${lifeFc.border};">
            <td class="sticky-col-2" style="background:${lifeFc.bg}; border-right:2px solid #475569; padding:4px 6px; width:125px; min-width:125px; max-width:125px;">
                <button type="button" class="btn btn-outline toggle-master-floor-btn" data-floor="life" style="width:100%; font-size:0.75rem; padding:2px 6px; font-weight:700; background:${isLifeExp ? '#f1f5f9' : '#ffffff'}; color:${lifeFc.badgeColor}; border-color:${lifeFc.border}; box-shadow: 0 1px 2px rgba(0,0,0,0.05); cursor:pointer;">
                    ${isLifeExp ? '▲折りたたむ' : '⚡表示する'}
                </button>
            </td>`;
        for (let d = 0; d < numDays; d++) {
            const thickCls = getDayBorderClass(d);
            html += `<td class="${thickCls} col-day-fixed" style="width:52px; min-width:52px; max-width:52px; background:${lifeFc.bg}; border-bottom:2px solid ${lifeFc.border};"></td>`;
        }
        html += `<td colspan="9" style="background:${lifeFc.bg};"></td></tr>`;

        // 生活期スタッフ詳細行（isLifeExpのとき展開表示、master-editable-cellで直接微修正可能！）
        if (lifeStaffList.length === 0) {
            html += `<tr class="master-detail-row master-detail-life" style="display:${isLifeExp ? 'table-row' : 'none'}; background:#ffffff;">
                <td class="sticky-col-1" style="background:#f8fafc; color:#64748b; font-size:0.75rem; text-align:center; border-right:1px solid #cbd5e1;">-</td>
                <td class="sticky-col-2" style="background:#ffffff; color:#94a3b8; font-size:0.8rem; text-align:left; border-right:2px solid #475569; padding-left:8px;">※生活期のデータは未保存です</td>
                <td colspan="${numDays + 9}" style="background:#ffffff; color:#94a3b8; font-size:0.8rem; text-align:center; border-bottom:1px solid #e2e8f0;">-</td>
            </tr>`;
        }

        lifeStaffList.forEach((s, sIdx) => {
            if (s.isUnused) return;
            const sec = s.lifeSection || (s.haSection || '訪問');
            const row = (lifeGrid && lifeGrid[sIdx]) ? lifeGrid[sIdx] : (s.days || []);
            const secBadgeBg = sec === '訪問' ? '#e0f2fe' : (sec === '通所' ? '#fef3c7' : (sec === 'Cl1' || sec === 'Cl2' ? '#ffedd5' : '#d1fae5'));
            const secBadgeColor = sec === '訪問' ? '#0369a1' : (sec === '通所' ? '#92400e' : (sec === 'Cl1' || sec === 'Cl2' ? '#c2410c' : '#065f46'));

            html += `<tr class="master-detail-row master-detail-life" style="display:${isLifeExp ? 'table-row' : 'none'}; background:#ffffff;">
                <td class="sticky-col-1" style="background:${secBadgeBg}; color:${secBadgeColor}; font-size:0.75rem; font-weight:700; text-align:center; border-right:1px solid #cbd5e1;">${sec}</td>
                <td class="sticky-col-2" style="background:#ffffff; font-weight:600; text-align:left; border-right:2px solid #475569; padding-left:8px;">${escapeHtmlText(s.name)}</td>`;

            let sWork = 0, sOff = 0, sPaid = 0, sRef = 0, sEarly = 0, sLate = 0, sEve = 0, sH8 = 0;
            const isZero = !!(s.isZeroCount || s.isLongLeave || s.lifeSection === '管理' || s.lifeSection === 'Cl1');

            // ★ ユーザー指示: マスターテーブルリアルタイム制約チェック実行（生活期スタッフ）
            const sRowSyms = [];
            for (let d = 0; d < numDays; d++) {
                const c = row ? row[d] : null;
                sRowSyms.push((c && typeof c === 'object') ? (c.symbol || '') : (c || ''));
            }
            const sCheck = evaluateStaffScheduleRow(s, sRowSyms, term.dates);
            if (sCheck.errors && sCheck.errors.length > 0) {
                allMasterErrors.push(...sCheck.errors);
            }

            for (let d = 0; d < numDays; d++) {
                const thickCls = getDayBorderClass(d);
                const cell = row ? row[d] : null;
                const sym = (cell && typeof cell === 'object') ? (cell.symbol || '') : (cell || '');
                if (sym) {
                    if (sym === '休') sOff += 1.0;
                    else if (isPaidHolidaySymbol(sym)) sPaid += 1.0;
                    else if (isRefreshHolidaySymbol(sym)) sRef += 1.0;
                    else if (sym === '早' || sym === 'ハヤ') { sEarly++; if (!isZero) sWork += 1.0; }
                    else if (sym === '遅') { sLate++; if (!isZero) sWork += 1.0; }
                    else if (sym === 'E') { sEve++; if (!isZero) sWork += 1.0; }
                    else if (sym === '8時') { sH8++; if (!isZero) sWork += 1.0; }
                    else if (isWorkSymbol(sym)) { if (!isZero) sWork += 1.0; }
                }

                const originalWish = (s.days && s.days[d]) ? s.days[d] : '';
                const isRefCell = isRefreshHolidaySymbol(sym) || isRefreshHolidaySymbol(originalWish);
                const isCellFixed = !isRefCell && !!((originalWish !== '' && originalWish === sym) || (cell && typeof cell === 'object' && cell.isFixed && originalWish !== ''));
                const color = isCellFixed ? '#dc2626' : (isRefCell ? '#0f172a' : '#334155');
                let specialCls = '';
                if (sym === '早' || sym === 'ハヤ') specialCls = ' cell-special-early';
                else if (sym === '遅') specialCls = ' cell-special-late';
                else if (sym === 'E') specialCls = ' cell-special-eve';
                else if (sym === '8時') specialCls = ' cell-special-h8';

                // ★ ユーザー指示: 制約違反セル（連勤10や週休2日違反、特殊勤務翌日休違反等）に青い網掛け（.conflict-highlight）を適用
                const hasConflict = !!(sCheck.dayConflicts && sCheck.dayConflicts[d] && sCheck.dayConflicts[d].length > 0);
                const conflictCls = hasConflict ? ' conflict-highlight' : '';
                const conflictReasons = hasConflict ? sCheck.dayConflicts[d].join(' / ') : '';
                const conflictTitle = hasConflict ? `⚠️ 【制約違反】${conflictReasons}` : '';
                const titleText = conflictTitle || (isCellFixed ? '🔒 事前固定希望枠（赤字・クリックで修正可能）' : 'システム自動配置（クリックで修正可能）');
                const bgStyle = (hasConflict || sym === '早' || sym === 'ハヤ' || sym === '遅' || sym === 'E' || sym === '8時') ? '' : 'background:#ffffff;';

                const fixedCls = isCellFixed ? 'fixed-cell' : (isRefCell ? 'auto-ref-cell' : 'auto-cell');

                html += `<td class="${thickCls} ${fixedCls}${specialCls}${conflictCls} master-editable-cell col-day-fixed" data-sym="${sym}" data-floor="life" data-is-st="0" data-is-ha="0" data-staff-id="${s.id || ''}" data-staff-name="${escapeHtmlText(s.name)}" data-day="${d}" data-conflict-reason="${escapeHtmlText(conflictReasons)}" title="${escapeHtmlText(titleText)}" style="width:52px; min-width:52px; max-width:52px; ${bgStyle} color:${color}; font-weight:700; border-bottom:1px solid #e2e8f0; text-align:center; cursor:pointer;">${sym}</td>`;
            }

            const isOffConflict = (!s.isUnused && !isZero && Number(sOff.toFixed(1)) !== 8);
            if (isOffConflict) {
                allMasterErrors.push(`【${s.name}】公休日数が8日ではありません（現在:${Number(sOff.toFixed(1))}日 / 定数:8日）。`);
            }
            const offCls = isOffConflict ? 'conflict-highlight' : '';
            const offStyle = isOffConflict ? 'background:#dbeafe !important; color:#1d4ed8 !important;' : 'background:#ffffff; color:#1e293b;';
            const offTitle = isOffConflict ? `title="⚠️ 公休が8日ではありません（現在:${Number(sOff.toFixed(1))}日 / 定数:8日）"` : 'title="公休8日"';

            html += `
                <td class="stat-cell" style="font-weight:700; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sWork.toFixed(1))}</td>
                <td class="stat-cell ${offCls}" ${offTitle} style="font-weight:700; text-align:center; ${offStyle} border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sOff.toFixed(1))}</td>
                <td class="stat-cell" style="font-weight:800; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sPaid.toFixed(1))}</td>
                <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#1e293b; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${Number(sRef.toFixed(1))}</td>
                <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${sEarly}</td>
                <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${sLate}</td>
                <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${sEve}</td>
                <td class="stat-cell" style="font-weight:600; text-align:center; background:#ffffff; color:#334155; border-bottom:1px solid #e2e8f0; font-size:0.8rem;">${sH8}</td>
                <td class="remarks-cell" style="background:#ffffff; color:#475569; font-size:0.78rem; text-align:left; padding:2px 8px; border-bottom:1px solid #e2e8f0; white-space:normal; word-break:break-all;">${escapeHtmlText(s.remarks || '')}</td>
            </tr>`;
        });

        checkTbody.innerHTML = html;

        // ★ ユーザー指示: マスターテーブル上部のアラートバナーに制約指摘事項を表示
        const masterBanner = document.getElementById('checkConflictAlertBanner');
        if (masterBanner) {
            if (allMasterErrors.length > 0) {
                masterBanner.classList.add('show');
                const errorListHtml = allMasterErrors.slice(0, 10).map(err => `<li style="margin-bottom:2px;">${err}</li>`).join('');
                const moreMsg = allMasterErrors.length > 10 ? `<li style="color:#64748b; font-style:italic;">...他 ${allMasterErrors.length - 10} 件の指摘事項</li>` : '';
                masterBanner.innerHTML = `
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; width:100%;">
                        <div style="display:flex; align-items:flex-start; gap:10px;">
                            <span style="font-size:1.4rem;">⚠️</span>
                            <div>
                                <strong style="color:#1e3a8a; font-size:0.95rem;">
                                    マスターテーブル制約チェック: ${allMasterErrors.length}件の指摘事項（青い網掛けセル）
                                </strong>
                                <div style="font-size:0.82rem; color:#2563eb; margin: 3px 0 6px 0;">
                                    該当セルをクリックまたはコピペで勤務や休日を修正してください。条件が解決すると網掛けは自動的に消えます。（最終判断としてこのまま保存・印刷することも可能です）
                                </div>
                                <ul style="font-size:0.8rem; color:#1e293b; margin:0; padding-left:18px; max-height:130px; overflow-y:auto;">
                                    ${errorListHtml}
                                    ${moreMsg}
                                </ul>
                            </div>
                        </div>
                        <button class="btn btn-outline" style="font-size:0.75rem; padding:4px 10px; margin-left:12px; white-space:nowrap;" onclick="document.getElementById('checkConflictAlertBanner').classList.remove('show');">閉じる</button>
                    </div>
                `;
            } else {
                masterBanner.classList.remove('show');
                masterBanner.innerHTML = '';
            }
        }

        // トグルボタンのイベントリスナー付与（masterExpandedFloorsに展開状態を記録し、再描画時も100%維持）
        document.querySelectorAll('.toggle-master-floor-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const floorId = btn.dataset.floor;
                const isCurrentlyHidden = !masterExpandedFloors.has(floorId);
                if (isCurrentlyHidden) {
                    masterExpandedFloors.add(floorId);
                } else {
                    masterExpandedFloors.delete(floorId);
                }
                const rows = document.querySelectorAll(`.master-detail-${floorId}`);
                rows.forEach(r => {
                    r.style.display = isCurrentlyHidden ? 'table-row' : 'none';
                });
                btn.innerHTML = isCurrentlyHidden ? '▲折りたたむ' : '⚡表示する';
                btn.style.background = isCurrentlyHidden ? '#f1f5f9' : '#ffffff';
            });
        });

        // ★ 添付1準拠: マスターテーブル上で展開されたスタッフのセルを記号パレットまたはコピペで直接修正可能に！
        document.querySelectorAll('.master-editable-cell').forEach(cell => {
            cell.addEventListener('click', () => {
                // ★ ユーザー指示: コピペモード時は選択枠を付与してCtrl+C/Ctrl+Vの準備（誤上書き防止）
                if (isCopyMode) {
                    if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
                    selectedCopyCell = cell;
                    cell.classList.add('copy-selected-cell');
                    cell.focus();
                    return;
                }

                // 選択されているパレット記号を取得（チェック画面パレット優先、なければ入力画面パレット）
                const activeCheckBtn = document.querySelector('.check-palette-btn.selected');
                const activeInpBtn = document.querySelector('.palette-btn.selected');
                let selectedSym = activeCheckBtn ? activeCheckBtn.dataset.sym : (activeInpBtn ? activeInpBtn.dataset.sym : null);

                if (!selectedSym && selectedSym !== '') {
                    showToast('⚠️ 上部の記号パレットから変更したい記号（休、有、○など）を選択してください');
                    return;
                }

                if (selectedSym === 'CLEAR') selectedSym = '';
                updateMasterIntegrationCell(cell, selectedSym);
            });
        });

        // ★ マスターテーブル「📈 勤務分析・平準化ダッシュボード」に全館統合統計を反映！
        const masterRefBreakdown = [];
        allRefSyms.forEach(sym => {
            const item = masterRefBreakdownMap[sym];
            if (item && item.days > 0) {
                masterRefBreakdown.push({
                    symbol: item.symbol,
                    days: item.days,
                    staffCount: item.staffSet.size
                });
            }
        });

        const masterDaily = [];
        for (let d = 0; d < numDays; d++) {
            masterDaily.push({
                day: d + 1,
                totalWork: grandTotal[d],
                realWork: Number(grandReal[d].toFixed(1)),
                early: grandEarly[d],
                late: grandLate[d],
                eve: grandEve[d],
                h8: grandH8[d],
                sectionWork: { 'ST': 1 } // 二重加算防止フラグ
            });
        }

        const masterStats = {
            daily: masterDaily,
            staffStats: allMasterStaffStats,
            refBreakdown: masterRefBreakdown
        };

        renderStatsDashboard(masterStats);
        if (typeof renderOffsetTab === 'function') renderOffsetTab();
        updateUndoRedoUI();

        // ★ ユーザー指示: マスターテーブル最新確定最終7日データを自動集約・保存
        // （次ターム作成時に各階がマスターテーブルで微調整された最新実績を引っ張れるようにする）
        if (typeof saveMasterConfirmedLast7Days === 'function') {
            saveMasterConfirmedLast7Days(curStartDate);
        }
    }

    // ★ 添付1要件: 修正作業エリア／最終チェックでのSTセル直接修正
    function handleStCellEdit(cell) {
        const stId = cell.dataset.stId;
        const stIdx = parseInt(cell.dataset.stIdx, 10);
        const d = parseInt(cell.dataset.d, 10);
        let newSym = getActivePaletteSymbol(true);
        const activePaletteBtn = document.querySelector('.output-palette-btn.selected, .check-palette-btn.selected');
        if (activePaletteBtn && activePaletteBtn.dataset.sym !== undefined) {
            newSym = activePaletteBtn.dataset.sym;
        }
        if (newSym === 'CLEAR') newSym = '';

        const curStartDate = document.getElementById('masterTermSelect')?.value || document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const stKey = `shift_schedule_st_term_${curStartDate}`;
        let stData = null;
        try {
            const raw = localStorage.getItem(stKey);
            if (raw) stData = JSON.parse(raw);
        } catch (e) {}

        if (!stData) {
            stData = {
                staffList: (linkedStStaffData && linkedStStaffData.staffList) ? linkedStStaffData.staffList : [],
                outputGrid: (linkedStStaffData && linkedStStaffData.grid) ? linkedStStaffData.grid : []
            };
        }

        let targetIdx = -1;
        if (stData.staffList && Array.isArray(stData.staffList)) {
            targetIdx = stData.staffList.findIndex(s => (stId && String(s.id) === String(stId)));
        }
        if (targetIdx === -1) targetIdx = stIdx;

        if (!stData.outputGrid) stData.outputGrid = [];
        if (!stData.outputGrid[targetIdx]) {
            stData.outputGrid[targetIdx] = new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false }));
        }

        const curCell = stData.outputGrid[targetIdx][d];
        const oldSym = (curCell && typeof curCell === 'object') ? (curCell.symbol || '') : (curCell || '');
        const isFixed = (curCell && typeof curCell === 'object') ? !!curCell.isFixed : false;

        if (newSym === 'P') {
            pushHistory();
            stData.outputGrid[targetIdx][d] = { symbol: oldSym || '○', isFixed: !isFixed };
            localStorage.setItem(stKey, JSON.stringify(stData));
            loadLinkedSTData();
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], lastSolveResult ? lastSolveResult.stats : null);
            showToast(`🛡️ STスタッフの保護を${!isFixed ? '設定' : '解除'}しました`);
            return;
        }

        if (oldSym === newSym) return;

        pushHistory();
        stData.outputGrid[targetIdx][d] = { symbol: newSym, isFixed: isFixed };
        localStorage.setItem(stKey, JSON.stringify(stData));
        loadLinkedSTData();
        if (lastScheduler) {
            lastScheduler.stDailyWork = getLinkedSTDailyWork();
            lastScheduler.stDailyHeadCount = getLinkedSTDailyHeadCount();
            lastScheduler.stDailyFtWork = getLinkedSTDailyFtWork();
            lastScheduler.stDailyEarly = getLinkedSTDailyEarly();
            lastScheduler.stDailyLate = getLinkedSTDailyLate();
            lastScheduler.stDailyEve = getLinkedSTDailyEve();
            lastScheduler.stFloorFtCount = getLinkedSTFloorFtCount();
            const newStats = lastScheduler.calculateStats();
            if (lastSolveResult) lastSolveResult.stats = newStats;
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], newStats);
            renderStatsDashboard(newStats);
        } else {
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], lastSolveResult ? lastSolveResult.stats : null);
        }
        showToast(`✏️ STスタッフの勤務を「${newSym || '消去'}」に修正しました`);
    }

    // ★ 添付1要件: 修正作業エリア／最終チェックでのハーフマンセル直接修正
    function handleHaCellEdit(cell) {
        const haId = cell.dataset.haId;
        const haIdx = parseInt(cell.dataset.haIdx, 10);
        const d = parseInt(cell.dataset.d, 10);
        let newSym = getActivePaletteSymbol(true);
        const activePaletteBtn = document.querySelector('.output-palette-btn.selected, .check-palette-btn.selected');
        if (activePaletteBtn && activePaletteBtn.dataset.sym !== undefined) {
            newSym = activePaletteBtn.dataset.sym;
        }
        if (newSym === 'CLEAR') newSym = '';

        const curStartDate = document.getElementById('masterTermSelect')?.value || document.getElementById('termStartDate')?.value || currentWorkingStartDate || '2026-04-01';
        const lifeKey = `shift_schedule_life_term_${curStartDate}`;
        let lifeData = null;
        try {
            const raw = localStorage.getItem(lifeKey);
            if (raw) lifeData = JSON.parse(raw);
        } catch (e) {}

        if (!lifeData) {
            lifeData = {
                staffList: (linkedLifeStaffData && linkedLifeStaffData.staffList) ? linkedLifeStaffData.staffList : [],
                outputGrid: (linkedLifeStaffData && linkedLifeStaffData.grid) ? linkedLifeStaffData.grid : []
            };
        }

        let targetIdx = -1;
        if (lifeData.staffList && Array.isArray(lifeData.staffList)) {
            targetIdx = lifeData.staffList.findIndex(s => (haId && String(s.id) === String(haId)));
        }
        if (targetIdx === -1) targetIdx = haIdx;

        if (!lifeData.outputGrid) lifeData.outputGrid = [];
        if (!lifeData.outputGrid[targetIdx]) {
            lifeData.outputGrid[targetIdx] = new Array(NUM_DAYS).fill(null).map(() => ({ symbol: '', isFixed: false }));
        }

        const curCell = lifeData.outputGrid[targetIdx][d];
        const oldSym = (curCell && typeof curCell === 'object') ? (curCell.symbol || '') : (curCell || '');
        const isFixed = (curCell && typeof curCell === 'object') ? !!curCell.isFixed : false;

        if (newSym === 'P') {
            pushHistory();
            lifeData.outputGrid[targetIdx][d] = { symbol: oldSym || '○', isFixed: !isFixed };
            localStorage.setItem(lifeKey, JSON.stringify(lifeData));
            loadLinkedLifeData();
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], lastSolveResult ? lastSolveResult.stats : null);
            showToast(`🛡️ ハーフマンの保護を${!isFixed ? '設定' : '解除'}しました`);
            return;
        }

        if (oldSym === newSym) return;

        pushHistory();
        lifeData.outputGrid[targetIdx][d] = { symbol: newSym, isFixed: isFixed };
        localStorage.setItem(lifeKey, JSON.stringify(lifeData));
        loadLinkedLifeData();
        if (lastScheduler) {
            lastScheduler.lifeDailyWork = getLinkedLifeDailyWork();
            const newStats = lastScheduler.calculateStats();
            if (lastSolveResult) lastSolveResult.stats = newStats;
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], newStats);
            renderStatsDashboard(newStats);
        } else {
            renderOutputTable(lastSolveResult ? lastSolveResult.grid : [], lastSolveResult ? lastSolveResult.stats : null);
        }
        showToast(`✏️ ハーフマンの勤務を「${newSym || '消去'}」に修正しました`);
    }

    // 出力シートおよびチェックシートでのセルクリックによる手動調整イベント
    function attachOutputTableEvents() {
        document.querySelectorAll('#outputTableBody .day-cell, #checkTableBody .day-cell').forEach(cell => {
            cell.style.cursor = 'pointer';
            cell.addEventListener('click', () => {
                // ★ STスタッフセルの修正（記号パレットでの直接修正）
                if (cell.dataset.isSt === '1') {
                    handleStCellEdit(cell);
                    return;
                }

                // ★ ハーフマンセルの修正（記号パレットでの直接修正）
                if (cell.dataset.isHa === '1') {
                    handleHaCellEdit(cell);
                    return;
                }

                const s = parseInt(cell.dataset.s, 10);
                const d = parseInt(cell.dataset.d, 10);
                if (!lastSolveResult || !lastSolveResult.grid) return;

                // ★ コピペモード時の処理（出力シート/修正作業エリア）:
                // ユーザー指示: セルクリックでの勝手な貼り付けは完全廃止し、セルのフォーカス選択のみ行う。
                // コピーは Ctrl+C、貼り付けは Ctrl+V のみで行う！
                if (isCopyMode) {
                    if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
                    selectedCopyCell = cell;
                    cell.classList.add('copy-selected-cell');
                    return;
                }

                // ★ P（プロテクト）ボタンが選択されている場合: 固定保護のトグル切り替え
                if (currentOutputSelectedSymbol === 'P') {
                    pushHistory();
                    const cellData = lastSolveResult.grid[s][d];
                    cellData.isFixed = !cellData.isFixed;
                    const oldSym = cellData.symbol || '○';
                    if (cellData.isFixed && !cellData.symbol) {
                        cellData.symbol = '○';
                    }
                    // 希望入力シート側にも事前固定枠として連動
                    staffList[s].days[d] = cellData.isFixed ? cellData.symbol : '';

                    if (lastScheduler) {
                        lastScheduler.grid[s][d].isFixed = cellData.isFixed;
                        lastScheduler.grid[s][d].symbol = cellData.symbol;
                    }
                    renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
                    const staff = staffList[s];
                    const term = getTermInfo();

                    const dateInfo = term.dates[d];
                    showToast(cellData.isFixed
                        ? `🛡️ 【No.${staff.id} ${staff.name}】${dateInfo.label} をプロテクト（固定希望・赤字）に設定しました`
                        : `🔓 【No.${staff.id} ${staff.name}】${dateInfo.label} のプロテクトを解除しました`);
                    saveCurrentTermToStorage(); // ★ 修正作業エリアでのプロテクト操作を即時自動保存！
                    return;
                }

                let newSym = getActivePaletteSymbol(true);
                if (newSym === 'CLEAR') newSym = '';

                const cellData = lastSolveResult.grid[s][d];
                const oldSym = cellData.symbol || '';

                // すでに同じ記号なら変更なし
                if (oldSym === newSym) return;

                const applyEdit = () => {
                    // 履歴を保存（Undo可能にする）
                    pushHistory();

                    // グリッドのシンボルを更新
                    cellData.symbol = newSym;
                    if (lastScheduler) {
                        lastScheduler.grid[s][d].symbol = newSym;
                        const newStats = lastScheduler.calculateStats();
                        lastSolveResult.stats = newStats;
                        renderOutputTable(lastSolveResult.grid, newStats);
                        renderStatsDashboard(newStats);
                    } else {
                        renderOutputTable(lastSolveResult.grid, lastSolveResult.stats);
                    }

                    // ★ リアルタイム制約チェック＆網掛け更新（現在開いているタブに合わせてチェック）
                    const activeTab = document.querySelector('.tab-panel.active')?.id;
                    if (activeTab === 'outputTab') {
                        checkWorkAreaConstraints(false);
                    } else {
                        checkFinalConstraints(false);
                    }
                    saveCurrentTermToStorage(); // ★ 修正作業エリアでのセル編集を即時自動保存！
                };

                // ★ 事前固定希望枠（赤字）を修正する場合はポップアップで確認
                if (cellData.isFixed) {
                    const term = getTermInfo();

                    const dateInfo = term.dates[d];
                    const staff = staffList[s];
                    showConfirmEditFixedModal({
                        staffId: staff.id,
                        staffName: staff.name,
                        dateLabel: `${dateInfo.label} (${dateInfo.weekday})`,
                        oldSym: oldSym,
                        newSym: newSym || '（消去）'
                    }, applyEdit);
                    return;
                }

                // 通常セル（自動配置枠）はそのまま即座に適用
                applyEdit();
            });
        });
    }

    function resetStatsDashboard() {
        const setTxt = (id, txt) => {
            const el = document.getElementById(id);
            if (el) el.textContent = txt;
        };
        setTxt('statWeekdayBadge', '- 日間');
        setTxt('statWeekdayWorkRange', '- 〜 - 名');
        setTxt('statWeekdayAvgWork', '- 名');

        setTxt('statHolidayBadge', '- 日間');
        setTxt('statHolidayWorkRange', '- 〜 - 名');
        setTxt('statHolidayAvgWork', '- 名');
        setTxt('statSunHolSubInfo', '土曜日・日曜日・国民の祝日');

        setTxt('statTotalPaidDays', '- 日');
        setTxt('statPaidStaffCount', '- 名');

        setTxt('statWorkRange', '- 〜 - 名');
        setTxt('statAvgWork', '- 名');
        setTxt('statSpecialCounts', '-');

        const chartEl = document.getElementById('dailyWorkChart');
        if (chartEl) {
            chartEl.innerHTML = '<div style="color: #94a3b8; font-size: 0.85rem; margin: auto;">勤務表を自動生成するとグラフが表示されます</div>';
        }
    }

    // =========================================================================
    // ★ ver.40.0: 「①補正設定（7日×4段・0.5刻み）」＆ マスター「補正設定確認（3表構成）」
    // =========================================================================
    function formatOffsetVal(v, forceDecimal = false) {
        const rounded = Math.round((Number(v) || 0) * 10) / 10;
        if (rounded === 0) return '±0';
        const absStr = forceDecimal ? Math.abs(rounded).toFixed(1) : String(Math.abs(rounded));
        return rounded > 0 ? `+${absStr}` : `-${absStr}`;
    }

    function renderOffsetTab() {
        const customContainer = document.getElementById('offsetCustomContainer');
        const oldWrapper = document.getElementById('offsetSheetWrapper');
        if (oldWrapper) oldWrapper.style.display = 'none';
        if (!customContainer) return;

        const term = getTermInfo();
        const dates = term.dates || [];
        const activeTermDate = (isMaster && document.getElementById('masterTermSelect')?.value)
            || document.getElementById('termSelect')?.value
            || document.getElementById('termStartDate')?.value
            || currentWorkingStartDate
            || (dates[0] ? dates[0].dateStr : '2026-04-01');
        const badge = document.getElementById('offsetTermBadge');
        if (badge) {
            badge.textContent = `対象期間: ${term.first.m}/${term.first.day}〜${term.last.m}/${term.last.day}（${NUM_DAYS}日間）`;
        }

        if (isMaster) {
            // ★ マスターテーブル「補正設定確認」3表構成:
            //   1. 各階一覧（1階〜生活期）＋ 生活期の下に「合計」行
            //   2. 全フロア補正設定（日付・±0.5刻み・理由入力欄）
            //   3. 「最終補正結果」表（各階合計 ＋ 全フロア補正）
            const masterFloors = [
                { id: '1f', label: '1階', bg: '#eff6ff', color: '#1d4ed8' },
                { id: '2f', label: '2階', bg: '#fff7ed', color: '#c2410c' },
                { id: '3f', label: '3階', bg: '#f0fdf4', color: '#15803d' },
                { id: 'south', label: '南', bg: '#faf5ff', color: '#7e22ce' },
                { id: 'st', label: 'ST', bg: '#fdf2f8', color: '#be185d' },
                { id: 'life', label: '生活期', bg: '#f0fdfa', color: '#0f766e' }
            ];

            const defaultWardOffsets = createDefaultDayOffsets(dates);
            const floorSumOffsets = new Array(NUM_DAYS).fill(0);

            // 全フロア補正データの読み込み
            const globalKey = `shift_schedule_master_global_offsets_${activeTermDate}`;
            let globalOffsets = new Array(NUM_DAYS).fill(0);
            let globalReasons = new Array(NUM_DAYS).fill('');
            try {
                const rawG = localStorage.getItem(globalKey);
                if (rawG) {
                    const gObj = JSON.parse(rawG);
                    if (Array.isArray(gObj.offsets)) {
                        for (let d = 0; d < NUM_DAYS; d++) globalOffsets[d] = Number(gObj.offsets[d]) || 0;
                    }
                    if (Array.isArray(gObj.reasons)) {
                        for (let d = 0; d < NUM_DAYS; d++) globalReasons[d] = String(gObj.reasons[d] || '');
                    }
                }
            } catch (e) {}

            const saveMasterGlobalOffsets = () => {
                try {
                    localStorage.setItem(globalKey, JSON.stringify({
                        offsets: globalOffsets,
                        reasons: globalReasons,
                        updatedAt: Date.now()
                    }));
                } catch (e) {}
            };

            const buildDateHeaderRow = (col1Label, col2Label) => {
                let h = `<tr>
                    <th class="sticky-col-1 border-thick-right" style="min-width:72px; background:#e2e8f0; color:#0f172a;">${col1Label}</th>`;
                if (col2Label !== null) {
                    h += `<th class="sticky-col-2 border-thick-right" style="min-width:68px; background:#e2e8f0; color:#0f172a;">${col2Label}</th>`;
                }
                for (let d = 0; d < NUM_DAYS; d++) {
                    const di = dates[d];
                    const isSat = di && di.wIdx === 5;
                    const isSunHol = di && (di.wIdx === 6 || di.isHoliday);
                    const cCls = isSat ? 'col-sat' : (isSunHol ? 'col-sun' : '');
                    const thickCls = getDayBorderClass(d);
                    h += `<th class="offset-day-col ${cCls} ${thickCls}" style="text-align:center;">
                        <div style="font-weight:800; font-size:0.86rem;">${di ? di.label : (d + 1)}</div>
                        <div style="font-size:0.75rem; font-weight:700;">${di ? di.weekday : ''}${di && di.isHoliday ? ' (祝)' : ''}</div>
                    </th>`;
                }
                h += `</tr>`;
                return h;
            };

            // 表1: 各階補正一覧 ＋ 生活期の下に「合計」行
            let t1Body = '';
            masterFloors.forEach(fl => {
                let flData = null;
                try {
                    const raw = localStorage.getItem(`shift_schedule_${fl.id}_term_${activeTermDate}`);
                    if (raw) flData = JSON.parse(raw);
                } catch (e) {}

                const isZeroDefault = (fl.id === 'st' || fl.id === 'life');
                const offsets = (flData && Array.isArray(flData.dayOffsets) && flData.dayOffsets.length >= NUM_DAYS)
                    ? flData.dayOffsets.map(v => Number(v) || 0)
                    : (isZeroDefault ? new Array(NUM_DAYS).fill(0) : defaultWardOffsets);
                const reasons = (flData && Array.isArray(flData.dayOffsetReasons))
                    ? flData.dayOffsetReasons
                    : new Array(NUM_DAYS).fill('');

                for (let d = 0; d < NUM_DAYS; d++) {
                    floorSumOffsets[d] = Math.round((floorSumOffsets[d] + (offsets[d] || 0)) * 10) / 10;
                }

                t1Body += `<tr>
                    <td class="sticky-col-1 border-thick-right" rowspan="2" style="background:${fl.bg}; color:${fl.color}; font-weight:800; text-align:center; vertical-align:middle; border-bottom:3px solid #334155 !important;">${fl.label}</td>
                    <td class="sticky-col-2 border-thick-right" style="background:#f8fafc; font-weight:700; font-size:0.78rem; color:#334155;">補正値</td>`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const val = offsets[d] || 0;
                    const txt = formatOffsetVal(val);
                    const styleVal = val > 0
                        ? 'color:#1d4ed8; background:#dbeafe; font-weight:800;'
                        : (val < 0 ? 'color:#b91c1c; background:#fee2e2; font-weight:800;' : 'color:#64748b; background:#ffffff;');
                    t1Body += `<td class="offset-day-col ${getDayBorderClass(d)}" style="text-align:center; ${styleVal}">${txt}</td>`;
                }
                t1Body += `</tr>`;

                t1Body += `<tr>
                    <td class="sticky-col-2 border-thick-right" style="background:#f8fafc; font-weight:700; font-size:0.78rem; color:#334155; border-bottom:3px solid #334155 !important;">補正理由</td>`;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const rText = String(reasons[d] || '').trim();
                    const escaped = escapeHtmlText(rText);
                    const cellBg = rText ? 'background:#fefce8;' : 'background:#ffffff;';
                    const tooltip = rText ? `【${fl.label} ${dates[d] ? dates[d].label : ''} 補正理由】\n${rText}` : '（記載なし）';
                    t1Body += `<td class="offset-day-col master-offset-reason-cell ${getDayBorderClass(d)}" title="${escapeHtmlText(tooltip)}" style="${cellBg} border-bottom:3px solid #334155 !important;">${escaped || '<span style="color:#cbd5e1;">-</span>'}</td>`;
                }
                t1Body += `</tr>`;
            });

            // 生活期の下に「合計」行
            t1Body += `<tr style="background:#f1f5f9; font-weight:800;">
                <td class="sticky-col-1 border-thick-right" colspan="2" style="background:#e2e8f0; color:#0f172a; font-weight:800; text-align:center; border-top:4px double #334155 !important;">各階 合計</td>`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const sv = floorSumOffsets[d];
                const svStyle = sv > 0 ? 'color:#1d4ed8; background:#dbeafe;' : (sv < 0 ? 'color:#b91c1c; background:#fee2e2;' : 'color:#334155; background:#f8fafc;');
                t1Body += `<td class="offset-day-col ${getDayBorderClass(d)}" style="text-align:center; font-weight:800; border-top:4px double #334155 !important; ${svStyle}">${formatOffsetVal(sv, true)}</td>`;
            }
            t1Body += `</tr>`;

            // 表2: 全フロア補正設定（日付・±0.5刻み・空白理由欄）
            let t2Head = `<tr>`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const di = dates[d];
                const isSat = di && di.wIdx === 5;
                const isSunHol = di && (di.wIdx === 6 || di.isHoliday);
                const cCls = isSat ? 'col-sat' : (isSunHol ? 'col-sun' : '');
                const gv = globalOffsets[d] || 0;
                const gvCls = gv > 0 ? 'offset-pos' : (gv < 0 ? 'offset-neg' : '');
                t2Head += `<th class="offset-day-col ${cCls} ${getDayBorderClass(d)}" style="text-align:center; border-bottom:2px solid #475569;">
                    <div style="font-weight:800; font-size:0.86rem;">${di ? di.label : (d + 1)}</div>
                    <div style="font-size:0.74rem; font-weight:700; margin-bottom:4px;">${di ? di.weekday : ''}${di && di.isHoliday ? ' (祝)' : ''}</div>
                    <div class="master-global-offset-ctrl" data-d="${d}" style="display:inline-flex; align-items:center; justify-content:center; gap:4px;">
                        <button type="button" class="master-global-offset-btn" data-d="${d}" data-delta="-0.5" title="全フロア補正を-0.5">-</button>
                        <span class="master-global-offset-val ${gvCls}" data-d="${d}" style="min-width:36px; font-weight:800; font-size:0.86rem; text-align:center;">${formatOffsetVal(gv)}</span>
                        <button type="button" class="master-global-offset-btn" data-d="${d}" data-delta="0.5" title="全フロア補正を+0.5">+</button>
                    </div>
                </th>`;
            }
            t2Head += `</tr>`;

            let t2Body = `<tr>`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const gr = String(globalReasons[d] || '');
                const tooltip = gr.trim() ? `【全フロア ${dates[d] ? dates[d].label : ''} 補正理由】\n${gr}` : '全フロア共通の補正理由を記入してください';
                t2Body += `<td class="offset-day-col ${getDayBorderClass(d)}" style="background:#ffffff;">
                    <textarea class="offset-reason-input master-global-reason-input" data-d="${d}" placeholder="全フロア補正理由..." title="${escapeHtmlText(tooltip)}">${escapeHtmlText(gr)}</textarea>
                </td>`;
            }
            t2Body += `</tr>`;

            // 表3: 最終補正結果（各階合計 ＋ 全フロア補正）
            let t3Body = `<tr style="background:#ecfdf5; font-weight:800;">
                <td class="sticky-col-1 border-thick-right" style="background:#d1fae5; color:#065f46; font-weight:800; text-align:center;">最終補正値</td>`;
            for (let d = 0; d < NUM_DAYS; d++) {
                const finalV = Math.round((floorSumOffsets[d] + (globalOffsets[d] || 0)) * 10) / 10;
                const fStyle = finalV > 0 ? 'color:#1d4ed8; background:#dbeafe;' : (finalV < 0 ? 'color:#b91c1c; background:#fee2e2;' : 'color:#065f46; background:#ecfdf5;');
                t3Body += `<td class="offset-day-col master-final-offset-cell ${getDayBorderClass(d)}" data-d="${d}" style="text-align:center; font-weight:900; font-size:0.9rem; ${fStyle}">${formatOffsetVal(finalV, true)}</td>`;
            }
            t3Body += `</tr>`;

            customContainer.innerHTML = `
                <div class="master-offset-section-box">
                    <div class="master-offset-section-title">📋 各階 補正設定一覧 ＆ 各階合計</div>
                    <div class="sheet-wrapper" style="max-height:460px;">
                        <table class="sheet-table offset-setting-table">
                            <thead>${buildDateHeaderRow('フロア', '項目')}</thead>
                            <tbody>${t1Body}</tbody>
                        </table>
                    </div>
                </div>
                <div class="master-offset-section-box">
                    <div class="master-offset-section-title" style="border-left-color:#7c3aed; background:#f5f3ff; color:#5b21b6;">🌐 マスターテーブル補正設定</div>
                    <div class="sheet-wrapper" style="max-height:240px;">
                        <table class="sheet-table offset-setting-table">
                            <thead>${t2Head}</thead>
                            <tbody>${t2Body}</tbody>
                        </table>
                    </div>
                </div>
                <div class="master-offset-section-box">
                    <div class="master-offset-section-title" style="border-left-color:#059669; background:#ecfdf5; color:#065f46;">✅ 最終補正結果（各階合計 ＋ マスターテーブル補正）</div>
                    <div class="sheet-wrapper" style="max-height:160px;">
                        <table class="sheet-table offset-setting-table">
                            <thead>${buildDateHeaderRow('項目', null)}</thead>
                            <tbody>${t3Body}</tbody>
                        </table>
                    </div>
                </div>
            `;

            // 全フロア補正ボタン（0.5刻み）＆最終補正結果リアルタイム連動
            const refreshFinalRow = (d) => {
                const gv = globalOffsets[d] || 0;
                const valEl = customContainer.querySelector(`.master-global-offset-val[data-d="${d}"]`);
                if (valEl) {
                    valEl.textContent = formatOffsetVal(gv);
                    valEl.className = `master-global-offset-val ${gv > 0 ? 'offset-pos' : (gv < 0 ? 'offset-neg' : '')}`;
                }
                const finalV = Math.round((floorSumOffsets[d] + gv) * 10) / 10;
                const finalEl = customContainer.querySelector(`.master-final-offset-cell[data-d="${d}"]`);
                if (finalEl) {
                    finalEl.textContent = formatOffsetVal(finalV, true);
                    finalEl.style.color = finalV > 0 ? '#1d4ed8' : (finalV < 0 ? '#b91c1c' : '#065f46');
                    finalEl.style.background = finalV > 0 ? '#dbeafe' : (finalV < 0 ? '#fee2e2' : '#ecfdf5');
                }
            };

            customContainer.querySelectorAll('.master-global-offset-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const d = parseInt(btn.dataset.d, 10);
                    const delta = parseFloat(btn.dataset.delta);
                    if (isNaN(d) || isNaN(delta)) return;
                    const nextV = Math.round(((globalOffsets[d] || 0) + delta) * 10) / 10;
                    globalOffsets[d] = Math.max(-20, Math.min(20, nextV));
                    refreshFinalRow(d);
                    saveMasterGlobalOffsets();
                    if (typeof renderMasterIntegrationView === 'function') renderMasterIntegrationView();
                    if (typeof renderStatsDashboard === 'function') renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
                });
            });

            customContainer.querySelectorAll('.master-global-reason-input').forEach(ta => {
                const d = parseInt(ta.dataset.d, 10);
                ta.addEventListener('input', () => {
                    globalReasons[d] = ta.value;
                    const trimmed = ta.value.trim();
                    ta.title = trimmed ? `【全フロア ${dates[d] ? dates[d].label : ''} 補正理由】\n${trimmed}` : '全フロア共通の補正理由を記入してください';
                });
                ta.addEventListener('change', () => { globalReasons[d] = ta.value; saveMasterGlobalOffsets(); });
                ta.addEventListener('blur', () => { globalReasons[d] = ta.value; saveMasterGlobalOffsets(); });
            });
            return;
        }

        // ★ 生活期テーブル「①補正設定」: 訪問用(7日×4段)＋通所用(7日×4段)＝計56個（29日時は58個）
        //   マスターテーブルへは合計補正値と「訪:〜」「通:〜」の統合理由を自動同期！
        if (isLife) {
            const syncLifeCombinedOffsets = (d) => {
                const vOff = Number(lifeVisitOffsets[d]) || 0;
                const tOff = Number(lifeDaycareOffsets[d]) || 0;
                dayOffsets[d] = Math.round((vOff + tOff) * 10) / 10;

                const vR = String(lifeVisitOffsetReasons[d] || '').trim();
                const tR = String(lifeDaycareOffsetReasons[d] || '').trim();
                const parts = [];
                if (vR) parts.push(`訪:${vR}`);
                if (tR) parts.push(`通:${tR}`);
                dayOffsetReasons[d] = parts.join(' / ');
                if (lastScheduler) lastScheduler.dayOffsets = [...dayOffsets];
                updateDayOffsetDisplay();
            };

            const buildLifeHalfGrid = (kind, titleText, borderCol, bgTitle, txtCol, offsetsArr, reasonsArr) => {
                let g = `<div class="master-offset-section-box">
                    <div class="master-offset-section-title" style="border-left-color:${borderCol}; background:${bgTitle}; color:${txtCol};">${titleText}</div>`;
                for (let rowStart = 0; rowStart < NUM_DAYS; rowStart += 7) {
                    const rowEnd = Math.min(NUM_DAYS, rowStart + 7);
                    g += `<div class="offset-week-grid">`;
                    for (let d = rowStart; d < rowEnd; d++) {
                        const di = dates[d];
                        const isSat = di && di.wIdx === 5;
                        const isSunHol = di && (di.wIdx === 6 || di.isHoliday);
                        const cardCls = isSat ? 'is-sat' : (isSunHol ? 'is-sun' : '');
                        const val = Number(offsetsArr[d]) || 0;
                        const valStr = formatOffsetVal(val);
                        const valCls = val > 0 ? 'offset-pos' : (val < 0 ? 'offset-neg' : '');
                        const reason = String(reasonsArr[d] || '');
                        const prefixLabel = (kind === 'visit') ? '訪問' : '通所';
                        const tooltip = reason.trim()
                            ? `【${prefixLabel} ${di ? di.label : (d + 1)} 補正理由】\n${reason}`
                            : `${prefixLabel}の補正理由を入力してください`;

                        g += `
                            <div class="offset-day-card ${cardCls}">
                                <div class="offset-day-card-head">
                                    <span class="offset-day-card-date">${di ? di.label : (d + 1)} (${di ? di.weekday : ''}${di && di.isHoliday ? '・祝' : ''})</span>
                                    <div class="life-split-offset-ctrl" data-kind="${kind}" data-d="${d}" style="display:inline-flex; align-items:center; gap:4px;">
                                        <button type="button" class="life-split-offset-btn" data-kind="${kind}" data-d="${d}" data-delta="-0.5" title="${prefixLabel}補正を-0.5">-</button>
                                        <span class="life-split-offset-val ${valCls}" data-kind="${kind}" data-d="${d}" style="min-width:38px; font-weight:800; font-size:0.88rem; text-align:center;">${valStr}</span>
                                        <button type="button" class="life-split-offset-btn" data-kind="${kind}" data-d="${d}" data-delta="0.5" title="${prefixLabel}補正を+0.5">+</button>
                                    </div>
                                </div>
                                <textarea class="offset-reason-input life-split-reason-input" data-kind="${kind}" data-d="${d}" placeholder="${prefixLabel}の補正理由..." title="${escapeHtmlText(tooltip)}">${escapeHtmlText(reason)}</textarea>
                            </div>
                        `;
                    }
                    g += `</div>`;
                }
                g += `</div>`;
                return g;
            };

            customContainer.innerHTML =
                buildLifeHalfGrid('visit', '🚗 訪問 補正設定（7日×4段・0.5刻み）', '#0284c7', '#f0f9ff', '#0369a1', lifeVisitOffsets, lifeVisitOffsetReasons) +
                buildLifeHalfGrid('daycare', '🏥 通所 補正設定（7日×4段・0.5刻み）', '#d97706', '#fffbeb', '#b45309', lifeDaycareOffsets, lifeDaycareOffsetReasons);

            customContainer.querySelectorAll('.life-split-offset-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const kind = btn.dataset.kind;
                    const d = parseInt(btn.dataset.d, 10);
                    const delta = parseFloat(btn.dataset.delta);
                    if (isNaN(d) || isNaN(delta)) return;
                    const targetArr = (kind === 'visit') ? lifeVisitOffsets : lifeDaycareOffsets;
                    const nextV = Math.round(((Number(targetArr[d]) || 0) + delta) * 10) / 10;
                    targetArr[d] = Math.max(-10, Math.min(10, nextV));
                    const valEl = customContainer.querySelector(`.life-split-offset-val[data-kind="${kind}"][data-d="${d}"]`);
                    if (valEl) {
                        valEl.textContent = formatOffsetVal(targetArr[d]);
                        valEl.className = `life-split-offset-val ${targetArr[d] > 0 ? 'offset-pos' : (targetArr[d] < 0 ? 'offset-neg' : '')}`;
                    }
                    syncLifeCombinedOffsets(d);
                    saveCurrentTermToStorage();
                });
            });

            customContainer.querySelectorAll('.life-split-reason-input').forEach(ta => {
                const kind = ta.dataset.kind;
                const d = parseInt(ta.dataset.d, 10);
                const targetArr = (kind === 'visit') ? lifeVisitOffsetReasons : lifeDaycareOffsetReasons;
                const prefixLabel = (kind === 'visit') ? '訪問' : '通所';
                ta.addEventListener('input', () => {
                    targetArr[d] = ta.value;
                    const trimmed = ta.value.trim();
                    ta.title = trimmed ? `【${prefixLabel} ${dates[d] ? dates[d].label : ''} 補正理由】\n${trimmed}` : `${prefixLabel}の補正理由を入力してください`;
                    syncLifeCombinedOffsets(d);
                });
                ta.addEventListener('change', () => { targetArr[d] = ta.value; syncLifeCombinedOffsets(d); saveCurrentTermToStorage(); });
                ta.addEventListener('blur', () => { targetArr[d] = ta.value; syncLifeCombinedOffsets(d); saveCurrentTermToStorage(); });
            });
            return;
        }

        // ★ 各テーブル（1階〜南・ST）「①補正設定」: 横7日 × 縦4段（29日時は5段目1日）・0.5刻み
        let gridHtml = '';
        for (let rowStart = 0; rowStart < NUM_DAYS; rowStart += 7) {
            const rowEnd = Math.min(NUM_DAYS, rowStart + 7);
            gridHtml += `<div class="offset-week-grid">`;
            for (let d = rowStart; d < rowEnd; d++) {
                const di = dates[d];
                const isSat = di && di.wIdx === 5;
                const isSunHol = di && (di.wIdx === 6 || di.isHoliday);
                const cardCls = isSat ? 'is-sat' : (isSunHol ? 'is-sun' : '');
                const val = dayOffsets[d] || 0;
                const valStr = formatOffsetVal(val);
                const valCls = val > 0 ? 'offset-pos' : (val < 0 ? 'offset-neg' : '');
                const reason = String(dayOffsetReasons[d] || '');
                const tooltip = reason.trim()
                    ? `【${di ? di.label : (d + 1)} 補正理由】\n${reason}`
                    : '補正の理由（行事・会議・勉強会など）を入力してください';

                gridHtml += `
                    <div class="offset-day-card ${cardCls}">
                        <div class="offset-day-card-head">
                            <span class="offset-day-card-date">${di ? di.label : (d + 1)} (${di ? di.weekday : ''}${di && di.isHoliday ? '・祝' : ''})</span>
                            <div class="day-offset-ctrl" data-d="${d}" style="display:inline-flex; align-items:center; gap:2px;">
                                <button type="button" class="day-offset-btn offset-minus" data-d="${d}" title="補正を-0.5">-</button>
                                <span class="day-offset-val ${valCls}" data-d="${d}">${valStr}</span>
                                <button type="button" class="day-offset-btn offset-plus" data-d="${d}" title="補正を+0.5">+</button>
                            </div>
                        </div>
                        <textarea class="offset-reason-input" data-d="${d}" placeholder="補正理由を記入..." title="${escapeHtmlText(tooltip)}">${escapeHtmlText(reason)}</textarea>
                    </div>
                `;
            }
            gridHtml += `</div>`;
        }
        customContainer.innerHTML = gridHtml;

        // 補正理由入力イベント（ホバー全文リアルタイム更新＋永続保存）
        customContainer.querySelectorAll('.offset-reason-input').forEach(ta => {
            const d = parseInt(ta.dataset.d, 10);
            ta.addEventListener('input', () => {
                dayOffsetReasons[d] = ta.value;
                const trimmed = ta.value.trim();
                ta.title = trimmed
                    ? `【${dates[d] ? dates[d].label : ''} 補正理由】\n${trimmed}`
                    : '補正の理由（行事・会議・勉強会など）を入力してください';
            });
            ta.addEventListener('change', () => { dayOffsetReasons[d] = ta.value; saveCurrentTermToStorage(); });
            ta.addEventListener('blur', () => { dayOffsetReasons[d] = ta.value; saveCurrentTermToStorage(); });
        });
    }

    // =========================================================================
    // ★ ver.40.0: 全テーブル「集計データ」＆ 最適上下限グラフ・生活期2グラフ
    // =========================================================================
    function renderCustomStatsDashboard(stats) {
        const root = document.getElementById('customStatsDashboardRoot');
        if (!root) return;

        const oldGrid = document.querySelector('#statsTab .stats-grid');
        if (oldGrid) oldGrid.style.display = 'none';

        const term = getTermInfo();
        const dates = term.dates || [];
        const activeTermDate = (isMaster && document.getElementById('masterTermSelect')?.value)
            || document.getElementById('termSelect')?.value
            || document.getElementById('termStartDate')?.value
            || currentWorkingStartDate
            || (dates[0] ? dates[0].dateStr : '2026-04-01');

        const fmt1 = (n) => Number((n || 0).toFixed(1));
        const calcRange = (arr) => {
            if (!arr || arr.length === 0) return { min: 0, max: 0, diff: 0, avg: 0 };
            const min = Math.min(...arr);
            const max = Math.max(...arr);
            const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
            return { min: fmt1(min), max: fmt1(max), diff: fmt1(max - min), avg: fmt1(avg) };
        };
        const getSymFromCell = (c) => (c && typeof c === 'object') ? (c.symbol || '') : String(c || '');

        // --- 生活期データ計算ヘルパー（生活期テーブル＆マスターテーブル共通） ---
        const computeLifeMetrics = (useCurrentInMemory) => {
            const vWorkDay = new Array(NUM_DAYS).fill(0), vRealDay = new Array(NUM_DAYS).fill(0);
            const tWorkDay = new Array(NUM_DAYS).fill(0), tRealDay = new Array(NUM_DAYS).fill(0);
            const vH8Day = new Array(NUM_DAYS).fill(0);
            let vPaid = 0, vRef = 0, tPaid = 0, tRef = 0;
            let hasGrid = false;

            let lifeMasterArr = [];
            try {
                const rawLM = localStorage.getItem('shift_schedule_life_staff_master');
                if (rawLM) lifeMasterArr = JSON.parse(rawLM) || [];
            } catch (e) {}
            if (!Array.isArray(lifeMasterArr) || lifeMasterArr.length === 0) {
                lifeMasterArr = (typeof DEFAULT_STAFF_MASTERS !== 'undefined' && Array.isArray(DEFAULT_STAFF_MASTERS.life)) ? DEFAULT_STAFF_MASTERS.life : [];
            }

            let rawLStf = [], lGrd = null;
            if (useCurrentInMemory) {
                rawLStf = staffList || [];
                lGrd = (lastSolveResult && lastSolveResult.grid) ? lastSolveResult.grid : (lastScheduler ? lastScheduler.grid : null);
            } else {
                try {
                    const rawLife = localStorage.getItem(`shift_schedule_life_term_${activeTermDate}`);
                    if (rawLife) {
                        const lObj = JSON.parse(rawLife);
                        rawLStf = (Array.isArray(lObj.staffList) && lObj.staffList.length > 0) ? lObj.staffList : lifeMasterArr;
                        lGrd = lObj.outputGrid || null;
                    }
                } catch (e) {}
            }

            if (lGrd && Array.isArray(lGrd) && lGrd.length > 0) {
                hasGrid = true;
                rawLStf.forEach((rawSt, sIdx) => {
                    if (!rawSt) return;
                    const st = { ...rawSt };
                    const ms = lifeMasterArr.find(m => m && (m.id === st.id || m.name === st.name));
                    if (ms) {
                        if (!st.lifeSection && ms.lifeSection) st.lifeSection = ms.lifeSection;
                        if (!st.haSection && ms.haSection) st.haSection = ms.haSection;
                        if (st.isZeroCount === undefined && ms.isZeroCount !== undefined) st.isZeroCount = ms.isZeroCount;
                        if (st.isHalf === undefined && ms.isHalf !== undefined) st.isHalf = ms.isHalf;
                        if (st.isUnused === undefined && ms.isUnused !== undefined) st.isUnused = ms.isUnused;
                    }
                    if (st.isUnused) return;
                    const name = st.name || '';
                    if (!st.lifeSection) {
                        if (name.includes('訪問')) st.lifeSection = '訪問';
                        else if (name.includes('通所')) st.lifeSection = '通所';
                        else if (name.includes('クラーク')) st.lifeSection = 'Cl2';
                        else if (name.includes('ハーフ')) st.lifeSection = '通所';
                    }
                    if (!st.haSection && name.includes('ハ')) {
                        if (name.includes('南')) st.haSection = 'ハ南';
                        else if (name.includes('3')) st.haSection = 'ハ3';
                        else if (name.includes('4')) st.haSection = 'ハ4';
                        else if (name.includes('1')) st.haSection = 'ハ1';
                        else if (name.includes('2')) st.haSection = 'ハ2';
                    }
                    const sec = st.lifeSection || '';
                    const isHa12 = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
                    const isHa34 = (st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
                    // ★ ver.40.8: 生活期上部集計と100%同一の排他分類（管理・Cl1除外、訪問と通所の二重カウントを完全防止）
                    const isV = (sec !== '管理' && sec !== 'Cl1') && (sec === '訪問' || isHa12);
                    const isT = !isV && (sec !== '管理' && sec !== 'Cl1') && (sec === '通所' || sec === 'Cl2' || isHa34);
                    if (!isV && !isT) return;
                    const factor = st.isZeroCount ? 0 : ((st.isHalf || isHa12 || isHa34) ? 0.5 : 1.0);
                    const row = lGrd[sIdx] || [];
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const sym = getSymFromCell(row[d]);
                        let pAmt = 0;
                        if (sym === '有' || sym === '特') pAmt = 1.0;
                        else if (sym === '○/有' || sym === '有/○' || sym === '〇/有' || sym === '有/〇') pAmt = 0.5;
                        const rAmt = isRefreshHolidaySymbol(sym) ? 1 : 0;
                        if (isV) { vPaid += pAmt; vRef += rAmt; }
                        if (isT) { tPaid += pAmt; tRef += rAmt; }
                        if (sym === '8時' && isV) vH8Day[d]++;

                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        if (w > 0) {
                            if (isV) { vWorkDay[d] += w; vRealDay[d] += w * factor; }
                            if (isT) { tWorkDay[d] += w; tRealDay[d] += w * factor; }
                        }
                    }
                });
            }

            // ★ ver.40.7: 生活期（訪問・通所）のプラス補正を実数から差し引いて全画面統一
            let vOffsets = new Array(NUM_DAYS).fill(0);
            let tOffsets = new Array(NUM_DAYS).fill(0);
            if (useCurrentInMemory) {
                if (Array.isArray(lifeVisitOffsets)) vOffsets = lifeVisitOffsets;
                if (Array.isArray(lifeDaycareOffsets)) tOffsets = lifeDaycareOffsets;
            } else {
                try {
                    const rawL = localStorage.getItem(`shift_schedule_life_term_${activeTermDate}`);
                    if (rawL) {
                        const lObj = JSON.parse(rawL);
                        if (Array.isArray(lObj.lifeVisitOffsets)) vOffsets = lObj.lifeVisitOffsets;
                        if (Array.isArray(lObj.lifeDaycareOffsets)) tOffsets = lObj.lifeDaycareOffsets;
                    }
                } catch (e) {}
            }
            for (let d = 0; d < NUM_DAYS; d++) {
                const vo = Number(vOffsets[d]) || 0;
                const to = Number(tOffsets[d]) || 0;
                if (vo > 0) vRealDay[d] = Math.max(0, vRealDay[d] - vo);
                if (to > 0) tRealDay[d] = Math.max(0, tRealDay[d] - to);
            }

            const vWorkActive = [], vRealActive = [], tWorkActive = [], tRealActive = [];
            const h8Shortages = [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const di = dates[d];
                const isSat = di ? (di.wIdx === 5) : (d % 7 === 5);
                const isSun = di ? (di.wIdx === 6) : (d % 7 === 6);
                if (!isSat && !isSun) {
                    vWorkActive.push(vWorkDay[d]);
                    vRealActive.push(vRealDay[d]);
                }
                if (!isSun) {
                    tWorkActive.push(tWorkDay[d]);
                    tRealActive.push(tRealDay[d]);
                }
                if (hasGrid) {
                    const needH8 = (!isSat && !isSun) ? 1 : 0;
                    const dLabel = di ? di.label : `${d + 1}日目`;
                    if (vH8Day[d] < needH8) h8Shortages.push(`訪問${dLabel}8時が不足（${vH8Day[d]}/${needH8}）`);
                    else if (vH8Day[d] > needH8) h8Shortages.push(`訪問${dLabel}8時が過剰（${vH8Day[d]}/${needH8}）`);
                }
            }

            return {
                hasGrid,
                vWorkDay: vWorkDay.map(fmt1), vRealDay: vRealDay.map(fmt1),
                tWorkDay: tWorkDay.map(fmt1), tRealDay: tRealDay.map(fmt1),
                vW: calcRange(vWorkActive), vR: calcRange(vRealActive),
                tW: calcRange(tWorkActive), tR: calcRange(tRealActive),
                vPaid: fmt1(vPaid), vRef, tPaid: fmt1(tPaid), tRef,
                h8Shortages
            };
        };

        // --- 一般病棟集計ヘルパー ---
        const computeWardMetrics = (deptId, floorKey, floorLabel, useCurrentInMemory = false) => {
            let stf = [], grd = null, wardOffsets = new Array(NUM_DAYS).fill(0);
            if (useCurrentInMemory) {
                stf = staffList || [];
                grd = (lastSolveResult && lastSolveResult.grid) ? lastSolveResult.grid : (lastScheduler ? lastScheduler.grid : null);
                if (Array.isArray(dayOffsets)) wardOffsets = dayOffsets;
            } else {
                try {
                    const raw = localStorage.getItem(`shift_schedule_${deptId}_term_${activeTermDate}`);
                    if (raw) {
                        const dObj = JSON.parse(raw);
                        stf = dObj.staffList || [];
                        grd = dObj.outputGrid || null;
                        if (Array.isArray(dObj.dayOffsets)) wardOffsets = dObj.dayOffsets;
                    }
                } catch (e) {}
            }

            // ★ ver.40.3: ST連携データ（単体画面はメモリ上の linkedStStaffData を最優先、未ロード・マスター時は st_staff_master から floor 等を完全マージ！）
            let stStf = [], stGrd = null;
            if (useCurrentInMemory && linkedStStaffData && Array.isArray(linkedStStaffData.staffList) && linkedStStaffData.staffList.length > 0) {
                stStf = linkedStStaffData.staffList;
                stGrd = linkedStStaffData.grid || [];
            } else {
                try {
                    let stMasterArr = [];
                    try {
                        const rawStM = localStorage.getItem('shift_schedule_st_staff_master');
                        if (rawStM) stMasterArr = JSON.parse(rawStM) || [];
                    } catch (e) {}
                    if (!Array.isArray(stMasterArr) || stMasterArr.length === 0) {
                        stMasterArr = (typeof DEFAULT_STAFF_MASTERS !== 'undefined' && Array.isArray(DEFAULT_STAFF_MASTERS.st)) ? DEFAULT_STAFF_MASTERS.st : [];
                    }
                    const rawSt = localStorage.getItem(`shift_schedule_st_term_${activeTermDate}`);
                    if (rawSt) {
                        const stObj = JSON.parse(rawSt);
                        const allSt = (Array.isArray(stObj.staffList) && stObj.staffList.length > 0) ? stObj.staffList : stMasterArr;
                        const allStG = stObj.outputGrid || [];
                        allSt.forEach((rawS, idx) => {
                            if (!rawS) return;
                            const s = { ...rawS };
                            const ms = stMasterArr.find(m => m && (m.id === s.id || m.name === s.name));
                            if (ms) {
                                if (!s.floor && ms.floor) s.floor = ms.floor;
                                if (s.isHalf === undefined && ms.isHalf !== undefined) s.isHalf = ms.isHalf;
                                if (s.isZeroCount === undefined && ms.isZeroCount !== undefined) s.isZeroCount = ms.isZeroCount;
                                if (s.isUnused === undefined && ms.isUnused !== undefined) s.isUnused = ms.isUnused;
                            }
                            if (!s.isUnused && s.floor && (s.floor === floorKey || s.floor.includes(floorKey))) {
                                stStf.push(s);
                                stGrd = stGrd || [];
                                stGrd.push(allStG[idx] || []);
                            }
                        });
                    }
                } catch (e) {}
            }

            // ★ ver.40.3: ハーフマン連携データ（単体画面はメモリ上の linkedLifeStaffData を最優先、マスター時は life_staff_master から haSection 等を完全マージ！）
            let haStf = [], haGrd = null;
            const haKey = floorKey === '1F' ? 'ハ1' : (floorKey === '2F' ? 'ハ2' : (floorKey === '3F' ? 'ハ3' : (floorKey === '南' ? 'ハ南' : '')));
            if (useCurrentInMemory && linkedLifeStaffData && Array.isArray(linkedLifeStaffData.staffList) && linkedLifeStaffData.staffList.length > 0) {
                haStf = linkedLifeStaffData.staffList;
                haGrd = linkedLifeStaffData.grid || [];
            } else {
                try {
                    let lifeMasterArr = [];
                    try {
                        const rawLM = localStorage.getItem('shift_schedule_life_staff_master');
                        if (rawLM) lifeMasterArr = JSON.parse(rawLM) || [];
                    } catch (e) {}
                    if (!Array.isArray(lifeMasterArr) || lifeMasterArr.length === 0) {
                        lifeMasterArr = (typeof DEFAULT_STAFF_MASTERS !== 'undefined' && Array.isArray(DEFAULT_STAFF_MASTERS.life)) ? DEFAULT_STAFF_MASTERS.life : [];
                    }
                    const rawLife = localStorage.getItem(`shift_schedule_life_term_${activeTermDate}`);
                    if (rawLife && haKey) {
                        const lObj = JSON.parse(rawLife);
                        const allL = (Array.isArray(lObj.staffList) && lObj.staffList.length > 0) ? lObj.staffList : lifeMasterArr;
                        const allLG = lObj.outputGrid || [];
                        allL.forEach((rawS, idx) => {
                            if (!rawS) return;
                            const s = { ...rawS };
                            const ms = lifeMasterArr.find(m => m && (m.id === s.id || m.name === s.name));
                            if (ms) {
                                if (!s.haSection && ms.haSection) s.haSection = ms.haSection;
                                if (s.isUnused === undefined && ms.isUnused !== undefined) s.isUnused = ms.isUnused;
                            }
                            if (!s.isUnused && (s.haSection === haKey || (floorKey === '南' && s.haSection === 'ハ4'))) {
                                haStf.push(s);
                                haGrd = haGrd || [];
                                haGrd.push(allLG[idx] || []);
                            }
                        });
                    }
                } catch (e) {}
            }

            const dailyWork = new Array(NUM_DAYS).fill(0);
            const dailyReal = new Array(NUM_DAYS).fill(0);
            const dailyEarly = new Array(NUM_DAYS).fill(0);
            const dailyLate = new Array(NUM_DAYS).fill(0);
            const dailyEve = new Array(NUM_DAYS).fill(0);
            const dailyH8 = new Array(NUM_DAYS).fill(0);
            let paidCount = 0, refCount = 0;

            if (grd && Array.isArray(grd)) {
                stf.forEach((s, sIdx) => {
                    if (!s || s.isUnused) return;
                    const row = grd[sIdx] || [];
                    const factor = s.isZeroCount ? 0 : (s.isHalf ? 0.5 : 1.0);
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const sym = getSymFromCell(row[d]);
                        if (sym === '有' || sym === '特') paidCount += 1.0;
                        else if (sym === '○/有' || sym === '有/○' || sym === '〇/有' || sym === '有/〇') paidCount += 0.5;
                        if (isRefreshHolidaySymbol(sym)) refCount += 1;

                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        if (w > 0) { dailyWork[d] += w; dailyReal[d] += w * factor; }
                        if (sym === '早') dailyEarly[d]++;
                        if (sym === '遅') dailyLate[d]++;
                        if (sym === 'E') dailyEve[d]++;
                        if (sym === '8時') dailyH8[d]++;
                    }
                });
            }
            if (stGrd) {
                stStf.forEach((s, idx) => {
                    const row = stGrd[idx] || [];
                    const factor = s.isZeroCount ? 0 : (s.isHalf ? 0.5 : 1.0);
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const sym = getSymFromCell(row[d]);
                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        if (w > 0) { dailyWork[d] += w; dailyReal[d] += w * factor; }
                        if (sym === '早') dailyEarly[d]++;
                        if (sym === '遅') dailyLate[d]++;
                        if (sym === 'E') dailyEve[d]++;
                    }
                });
            }
            if (haGrd) {
                haStf.forEach((s, idx) => {
                    const row = haGrd[idx] || [];
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const sym = getSymFromCell(row[d]);
                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        // ★ ver.40.3: ハーフマン（生活期からの応援）は③人数修正の上部集計と完全一致させ、実数(0.5)のみ加算（病棟の出勤人数合計には加算しない）
                        if (w > 0) { dailyReal[d] += w * 0.5; }
                    }
                });
            }

            // ★ ver.40.7: 各階プラス補正分を差し引いた実数へ統一（③人数修正・マスター全フロア勤務確認と100%完全一致）
            for (let d = 0; d < NUM_DAYS; d++) {
                const off = Number(wardOffsets[d]) || 0;
                if (off > 0) dailyReal[d] = Math.max(0, dailyReal[d] - off);
            }

            const shortages = [];
            const hasGrid = !!(grd && Array.isArray(grd) && grd.length > 0);
            if (hasGrid) {
                const isSouthFl = (floorKey === '南');
                const needEarly = isSouthFl ? 2 : 3;
                const needLate = isSouthFl ? 2 : 1;
                for (let d = 0; d < NUM_DAYS; d++) {
                    const dLabel = dates[d] ? dates[d].label : `${d + 1}日目`;
                    const checkSpec = (actual, need, name) => {
                        if (actual < need) shortages.push(`${floorLabel}${dLabel}${name}が不足（${actual}/${need}）`);
                        else if (actual > need) shortages.push(`${floorLabel}${dLabel}${name}が過剰（${actual}/${need}）`);
                    };
                    checkSpec(dailyEarly[d], needEarly, '早');
                    checkSpec(dailyLate[d], needLate, '遅');
                    checkSpec(dailyEve[d], 2, 'E');
                    checkSpec(dailyH8[d], 1, '8時');
                }
            }

            return {
                floorLabel, hasGrid,
                dailyWork: dailyWork.map(fmt1),
                dailyReal: dailyReal.map(fmt1),
                paidCount: fmt1(paidCount),
                refCount,
                shortages
            };
        };

        // ============================================================
        // 1. 生活期テーブル「④集計データ」（2行構成＋訪問/通所 2グラフ）
        // ============================================================
        if (isLife) {
            const lm = computeLifeMetrics(true);
            const h8Html = lm.h8Shortages.length > 0
                ? `<div class="v39-shortage-list">${lm.h8Shortages.map(s => `<div>• ${escapeHtmlText(s)}</div>`).join('')}</div>`
                : (lm.hasGrid
                    ? `<div style="color:#047857; font-weight:700; font-size:0.92rem; padding:6px 0;">✅ 全日程で過不足なし</div>`
                    : `<div class="v40-stat-sub">勤務表作成後に表示されます</div>`);

            root.innerHTML = `
                <div class="v39-stats-section-title life-title">🏡 生活期 集計データ</div>
                <div class="v40-stats-row-3">
                    <div class="v40-stat-card" style="border-top:4px solid #0284c7;">
                        <div class="v40-stat-card-header">訪問の出勤人数・実数</div>
                        <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${lm.vW.min}〜${lm.vW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${lm.vW.diff})</span></div>
                        <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${lm.vR.min}〜${lm.vR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${lm.vR.diff})</span></div>
                        <div class="v40-stat-sub">訪問稼働日（月曜日〜金曜日・土日休館除く）</div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #d97706;">
                        <div class="v40-stat-card-header">通所の出勤人数・実数</div>
                        <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${lm.tW.min}〜${lm.tW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${lm.tW.diff})</span></div>
                        <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${lm.tR.min}〜${lm.tR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${lm.tR.diff})</span></div>
                        <div class="v40-stat-sub">通所稼働日（月曜日〜土曜日・日曜休館除く）</div>
                    </div>
                </div>
                <div class="v40-stats-row-3">
                    <div class="v40-stat-card" style="border-top:4px solid #0ea5e9;">
                        <div class="v40-stat-card-header">訪問有休・リフ数</div>
                        <div class="v40-stat-line">有休使用数: <span class="v40-stat-big">${lm.vPaid}日</span></div>
                        <div class="v40-stat-line">リフ使用数: <span class="v40-stat-big">${lm.vRef}日</span></div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #f59e0b;">
                        <div class="v40-stat-card-header">通所有休・リフ数</div>
                        <div class="v40-stat-line">有休使用数: <span class="v40-stat-big">${lm.tPaid}日</span></div>
                        <div class="v40-stat-line">リフ使用数: <span class="v40-stat-big">${lm.tRef}日</span></div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #10b981;">
                        <div class="v40-stat-card-header">訪問8時の過不足（${lm.h8Shortages.length}件）</div>
                        ${h8Html}
                    </div>
                </div>
            `;

            // 生活期専用 2グラフ描画（訪問日別実数グラフ・通所日別実数グラフ）
            const dualRoot = document.getElementById('lifeDualChartRoot');
            const singleChartCard = document.getElementById('dailyWorkChart')?.closest('.toolbar-card');
            if (singleChartCard) singleChartCard.style.display = 'none';
            if (dualRoot) {
                const buildLifeChartCard = (title, realArr, workArr, activeCheck, accentColor) => {
                    const activeVals = realArr.filter((v, d) => activeCheck(d) && v > 0);
                    const minVal = activeVals.length > 0 ? Math.min(...activeVals) : 0;
                    const maxVal = activeVals.length > 0 ? Math.max(...activeVals) : 10;
                    const minScale = Math.max(0, Math.floor(minVal - 1.5));
                    const maxScale = Math.ceil(maxVal + 1);
                    const range = Math.max(1, maxScale - minScale);

                    let barsHtml = '';
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const di = dates[d];
                        const val = realArr[d] || 0;
                        const wVal = workArr[d] || 0;
                        const isActiveDay = activeCheck(d);
                        let pct = 0;
                        if (isActiveDay && val > 0) {
                            pct = 12 + ((val - minScale) / range) * 86;
                            pct = Math.min(100, Math.max(8, pct));
                        }
                        let barColor = accentColor;
                        let dayLabelColor = '#64748b';
                        if (di.isHoliday || di.wIdx === 6) { barColor = isActiveDay ? '#ef4444' : '#cbd5e1'; dayLabelColor = '#dc2626'; }
                        else if (di.wIdx === 5) { barColor = isActiveDay ? '#0ea5e9' : '#cbd5e1'; dayLabelColor = '#0284c7'; }
                        const dayBadge = di.isHoliday ? '祝' : di.weekday;
                        barsHtml += `
                            <div style="flex:1; display:flex; flex-direction:column; align-items:center; gap:3px;" title="${di.label} (${di.weekday}): 合計実数 ${val}名 (合計出勤人数 ${wVal}名 / スケール: ${minScale}〜${maxScale}名)">
                                <span style="font-size:0.65rem; font-weight:700; color:${isActiveDay ? '#1e293b' : '#94a3b8'}; white-space:nowrap;">${isActiveDay ? val : '休'}</span>
                                <div style="width:100%; background:#f1f5f9; height:120px; border-radius:4px; display:flex; align-items:flex-end; position:relative;">
                                    <div style="width:100%; background:${barColor}; height:${pct}%; border-radius:4px; transition:height 0.3s;"></div>
                                </div>
                                <span style="font-size:0.62rem; font-weight:700; color:${dayLabelColor}; white-space:nowrap;">${di.label}</span>
                                <span style="font-size:0.62rem; color:${dayLabelColor};">${dayBadge}</span>
                            </div>`;
                    }
                    return `
                        <div class="toolbar-card" style="flex-direction:column; align-items:stretch; margin-bottom:12px;">
                            <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:0.75rem; flex-wrap:wrap; gap:8px;">
                                <div style="font-weight:800; color:#1e293b; font-size:0.95rem;">📊 ${title}（${NUM_DAYS}日間）</div>
                                <div style="font-size:0.78rem; color:#475569; font-weight:700; background:#f1f5f9; padding:2px 10px; border-radius:4px; border:1px solid #e2e8f0;">縦目盛り: MAX ${maxScale}名 〜 MIN ${minScale}名</div>
                            </div>
                            <div style="display:flex; align-items:flex-end; gap:4px; height:170px; padding-top:16px; border-bottom:1px solid #cbd5e1;">${barsHtml}</div>
                        </div>`;
                };

                dualRoot.innerHTML =
                    buildLifeChartCard('訪問日別実数グラフ', lm.vRealDay, lm.vWorkDay, (d) => { const di = dates[d]; return di ? (di.wIdx !== 5 && di.wIdx !== 6) : (d % 7 !== 5 && d % 7 !== 6); }, '#0284c7') +
                    buildLifeChartCard('通所日別実数グラフ', lm.tRealDay, lm.tWorkDay, (d) => { const di = dates[d]; return di ? (di.wIdx !== 6) : (d % 7 !== 6); }, '#d97706');
            }
            return;
        }

        // ============================================================
        // 2. STテーブル「⑤集計データ」（2行構成・STフォントサイズ維持）
        // ============================================================
        if (isST) {
            const stGrd = (lastSolveResult && lastSolveResult.grid) ? lastSolveResult.grid : (lastScheduler ? lastScheduler.grid : null);
            const hasGrid = !!(stGrd && Array.isArray(stGrd) && stGrd.length > 0);
            const dailyWork = new Array(NUM_DAYS).fill(0);
            const dailyReal = new Array(NUM_DAYS).fill(0);
            let paidCount = 0, refCount = 0;
            const stShortages = [];

            if (hasGrid) {
                const floorEarlyDayMap = {};
                staffList.forEach((st, sIdx) => {
                    if (!st || st.isUnused) return;
                    const row = stGrd[sIdx] || [];
                    const factor = st.isZeroCount ? 0 : (st.isHalf ? 0.5 : 1.0);
                    let earlyCnt = 0;
                    for (let d = 0; d < NUM_DAYS; d++) {
                        const sym = getSymFromCell(row[d]);
                        if (sym === '有' || sym === '特') paidCount += 1.0;
                        else if (sym === '○/有' || sym === '有/○' || sym === '〇/有' || sym === '有/〇') paidCount += 0.5;
                        if (isRefreshHolidaySymbol(sym)) refCount += 1;
                        if (sym === '早') {
                            earlyCnt++;
                            const flKey = (st.floor || '').trim();
                            if (flKey) {
                                const k = `${flKey}_${d}`;
                                floorEarlyDayMap[k] = (floorEarlyDayMap[k] || 0) + 1;
                            }
                        }
                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        if (w > 0) { dailyWork[d] += w; dailyReal[d] += w * factor; }
                    }
                });
                // ★ ユーザー指示 (ver.40.1): 特殊勤務の過不足は個人別ではなく、日別・階別の規定異常（同日同階での早番重複等）のみ通知
                Object.entries(floorEarlyDayMap).forEach(([k, cnt]) => {
                    if (cnt > 1) {
                        const [flKey, dStr] = k.split('_');
                        const dIdx = parseInt(dStr, 10);
                        const flDisp = flKey.replace('F', '階');
                        stShortages.push(`${flDisp} ${dates[dIdx] ? dates[dIdx].label : (dIdx + 1)} 早が過剰（${cnt}/1）`);
                    }
                });
            }

            // ★ ver.40.7: STテーブルもプラス補正分を差し引いた実数へ統一
            for (let d = 0; d < NUM_DAYS; d++) {
                const stOff = (Array.isArray(dayOffsets) && dayOffsets[d]) ? Number(dayOffsets[d]) : 0;
                if (stOff > 0) dailyReal[d] = Math.max(0, dailyReal[d] - stOff);
                dailyReal[d] = fmt1(dailyReal[d]);
            }
            window.__latestAdjustedDailyReal = dailyReal.slice();
            window.__latestAdjustedDailyWork = dailyWork.map(fmt1);

            const wdWork = [], wdReal = [], holWork = [], holReal = [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const di = dates[d];
                const isHol = di && (di.wIdx === 5 || di.wIdx === 6 || di.isHoliday);
                if (isHol) { holWork.push(dailyWork[d]); holReal.push(dailyReal[d]); }
                else { wdWork.push(dailyWork[d]); wdReal.push(dailyReal[d]); }
            }
            const wdW = calcRange(wdWork), wdR = calcRange(wdReal);
            const hlW = calcRange(holWork), hlR = calcRange(holReal);
            const allW = calcRange(dailyWork), allR = calcRange(dailyReal);

            const stShortHtml = stShortages.length > 0
                ? `<div class="v39-shortage-list">${stShortages.map(s => `<div>• ${escapeHtmlText(s)}</div>`).join('')}</div>`
                : (hasGrid
                    ? `<div style="color:#047857; font-weight:700; font-size:0.92rem; padding:6px 0;">✅ 過不足・重複なし</div>`
                    : `<div class="v40-stat-sub">勤務表作成後に表示されます</div>`);

            root.innerHTML = `
                <div class="v39-stats-section-title" style="border-left-color:#db2777; background:#fdf2f8; color:#9d174d;">🗣️ ST 集計データ</div>
                <div class="v40-stats-row-3">
                    <div class="v40-stat-card" style="border-top:4px solid #2563eb;">
                        <div class="v40-stat-card-header">平日の出勤人数・実数</div>
                        <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${wdW.min}〜${wdW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${wdW.diff})</span></div>
                        <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${wdR.min}〜${wdR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${wdR.diff})</span></div>
                        <div class="v40-stat-sub">月〜金（国民の祝日を除く）</div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #dc2626;">
                        <div class="v40-stat-card-header">土日の出勤人数・実数</div>
                        <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${hlW.min}〜${hlW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${hlW.diff})</span></div>
                        <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${hlR.min}〜${hlR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${hlR.diff})</span></div>
                        <div class="v40-stat-sub">土曜日・日曜日・国民の祝日</div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #64748b;">
                        <div class="v40-stat-card-header">ターム出勤人数・実数の平均</div>
                        <div class="v40-stat-line">出勤人数平均: <span class="v40-stat-big">${allW.avg}名</span></div>
                        <div class="v40-stat-line">実数平均: <span class="v40-stat-big">${allR.avg}名</span></div>
                        <div class="v40-stat-sub">当ターム全${NUM_DAYS}日間の1日あたり平均</div>
                    </div>
                </div>
                <div class="v40-stats-row-3">
                    <div class="v40-stat-card" style="border-top:4px solid #f59e0b;">
                        <div class="v40-stat-card-header">有休・リフ数</div>
                        <div class="v40-stat-line">有休使用数: <span class="v40-stat-big">${fmt1(paidCount)}日</span></div>
                        <div class="v40-stat-line">リフ使用数: <span class="v40-stat-big">${refCount}日</span></div>
                    </div>
                    <div class="v40-stat-card" style="border-top:4px solid #10b981;">
                        <div class="v40-stat-card-header">特殊勤務の過不足（${stShortages.length}件）</div>
                        ${stShortHtml}
                    </div>
                </div>
            `;
            return;
        }

        // ============================================================
        // 3. マスターテーブル「全フロア集計データ確認」（指定並び順＆文言統一）
        // ============================================================
        if (isMaster) {
            const wards = [
                computeWardMetrics('1f', '1F', '1階', false),
                computeWardMetrics('2f', '2F', '2階', false),
                computeWardMetrics('3f', '3F', '3階', false),
                computeWardMetrics('south', '南', '南', false)
            ];

            // ★ ver.40.7: マスターテーブル補正（shift_schedule_master_global_offsets_...）を読み込み、プラス補正分を病棟実数合計から差し引く
            const masterGlobalOffsets = new Array(NUM_DAYS).fill(0);
            try {
                const rawGlobal = localStorage.getItem(`shift_schedule_master_global_offsets_${activeTermDate}`);
                if (rawGlobal) {
                    const gObj = JSON.parse(rawGlobal);
                    if (Array.isArray(gObj.offsets)) {
                        for (let d = 0; d < NUM_DAYS; d++) masterGlobalOffsets[d] = Number(gObj.offsets[d]) || 0;
                    }
                }
            } catch (e) {}

            const sumDailyWork = new Array(NUM_DAYS).fill(0);
            const sumDailyReal = new Array(NUM_DAYS).fill(0);
            for (let d = 0; d < NUM_DAYS; d++) {
                wards.forEach(w => {
                    sumDailyWork[d] += w.dailyWork[d];
                    sumDailyReal[d] += w.dailyReal[d];
                });
                const mOff = masterGlobalOffsets[d] || 0;
                if (mOff > 0) sumDailyReal[d] = Math.max(0, sumDailyReal[d] - mOff);
                sumDailyReal[d] = fmt1(sumDailyReal[d]);
            }
            window.__latestAdjustedDailyReal = sumDailyReal.slice();
            window.__latestAdjustedDailyWork = sumDailyWork.map(fmt1);

            const wdWork = [], wdReal = [], holWork = [], holReal = [];
            for (let d = 0; d < NUM_DAYS; d++) {
                const di = dates[d];
                const isHol = di && (di.wIdx === 5 || di.wIdx === 6 || di.isHoliday);
                if (isHol) { holWork.push(sumDailyWork[d]); holReal.push(sumDailyReal[d]); }
                else { wdWork.push(sumDailyWork[d]); wdReal.push(sumDailyReal[d]); }
            }

            const wdW = calcRange(wdWork), wdR = calcRange(wdReal);
            const hlW = calcRange(holWork), hlR = calcRange(holReal);
            const allW = calcRange(sumDailyWork), allR = calcRange(sumDailyReal);
            const totalPaid = fmt1(wards.reduce((a, w) => a + w.paidCount, 0));
            const totalRef = wards.reduce((a, w) => a + w.refCount, 0);
            const allShortages = wards.flatMap(w => w.shortages);

            const perFloorPaidRefHtml = wards.map(w =>
                `<div class="v39-stat-sub">・${w.floorLabel}: 有休 <strong>${w.paidCount}</strong>日 / リフ <strong>${w.refCount}</strong>日</div>`
            ).join('');

            const shortageHtml = allShortages.length > 0
                ? `<div class="v39-shortage-list">${allShortages.map(s => `<div>• ${escapeHtmlText(s)}</div>`).join('')}</div>`
                : `<div style="color:#047857; font-weight:700; font-size:0.84rem; padding:6px 0;">✅ 全フロア・全日程で過不足なし</div>`;

            const lm = computeLifeMetrics(false);
            const lifeH8ShortageHtml = lm.h8Shortages.length > 0
                ? `<div class="v39-shortage-list">${lm.h8Shortages.map(s => `<div>• ${escapeHtmlText(s)}</div>`).join('')}</div>`
                : (lm.hasGrid
                    ? `<div style="color:#047857; font-weight:700; font-size:0.84rem; padding:6px 0;">✅ 全日程で過不足なし</div>`
                    : `<div class="v39-stat-sub">勤務表作成後に表示されます</div>`);

            root.innerHTML = `
                <div class="v39-stats-section-title">🏥 病棟（1階〜南 全フロア）</div>
                <div class="v39-stats-row-5">
                    <div class="v39-stat-card" style="border-top:4px solid #2563eb;">
                        <div class="v39-stat-card-header">全フロア平日の出勤人数・実数</div>
                        <div class="v39-stat-line">合計出勤人数: <span class="v39-stat-big">${wdW.min}〜${wdW.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${wdW.diff})</span></div>
                        <div class="v39-stat-line">合計実数: <span class="v39-stat-big">${wdR.min}〜${wdR.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${wdR.diff})</span></div>
                        <div class="v39-stat-sub">月〜金（国民の祝日を除く）</div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #dc2626;">
                        <div class="v39-stat-card-header">全フロア土日の出勤人数・実数</div>
                        <div class="v39-stat-line">合計出勤人数: <span class="v39-stat-big">${hlW.min}〜${hlW.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${hlW.diff})</span></div>
                        <div class="v39-stat-line">合計実数: <span class="v39-stat-big">${hlR.min}〜${hlR.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${hlR.diff})</span></div>
                        <div class="v39-stat-sub">土曜日・日曜日・国民の祝日</div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #64748b;">
                        <div class="v39-stat-card-header">全フロアターム出勤人数・実数の平均</div>
                        <div class="v39-stat-line">出勤人数平均: <span class="v39-stat-big">${allW.avg}名</span></div>
                        <div class="v39-stat-line">実数平均: <span class="v39-stat-big">${allR.avg}名</span></div>
                        <div class="v39-stat-sub">当ターム全${NUM_DAYS}日間の1日あたり平均</div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #f59e0b;">
                        <div class="v39-stat-card-header">全フロア有休・リフ数</div>
                        <div class="v39-stat-line">合計: 有休 <span class="v39-stat-big">${totalPaid}日</span> / リフ <span class="v39-stat-big">${totalRef}日</span></div>
                        ${perFloorPaidRefHtml}
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #10b981;">
                        <div class="v39-stat-card-header">特殊勤務の過不足（${allShortages.length}件）</div>
                        ${shortageHtml}
                    </div>
                </div>

                <div class="v39-stats-section-title life-title">🏡 生活期（訪問・通所）</div>
                <div class="v39-stats-row-5">
                    <div class="v39-stat-card" style="border-top:4px solid #0284c7;">
                        <div class="v39-stat-card-header">訪問の出勤人数・実数</div>
                        <div class="v39-stat-line">合計出勤人数: <span class="v39-stat-big">${lm.vW.min}〜${lm.vW.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${lm.vW.diff})</span></div>
                        <div class="v39-stat-line">合計実数: <span class="v39-stat-big">${lm.vR.min}〜${lm.vR.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${lm.vR.diff})</span></div>
                        <div class="v39-stat-sub">稼働日（月〜金・土日休館除く）</div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #0ea5e9;">
                        <div class="v39-stat-card-header">訪問の有休・リフ数</div>
                        <div class="v39-stat-line">有休使用数: <span class="v39-stat-big">${lm.vPaid}日</span></div>
                        <div class="v39-stat-line">リフ使用数: <span class="v39-stat-big">${lm.vRef}日</span></div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #d97706;">
                        <div class="v39-stat-card-header">通所の出勤人数・実数</div>
                        <div class="v39-stat-line">合計出勤人数: <span class="v39-stat-big">${lm.tW.min}〜${lm.tW.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${lm.tW.diff})</span></div>
                        <div class="v39-stat-line">合計実数: <span class="v39-stat-big">${lm.tR.min}〜${lm.tR.max}名</span> <span class="v39-stat-sub">(ブレ幅 ${lm.tR.diff})</span></div>
                        <div class="v39-stat-sub">稼働日（月〜土・日曜休館除く）</div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #f59e0b;">
                        <div class="v39-stat-card-header">通所の有休・リフ数</div>
                        <div class="v39-stat-line">有休使用数: <span class="v39-stat-big">${lm.tPaid}日</span></div>
                        <div class="v39-stat-line">リフ使用数: <span class="v39-stat-big">${lm.tRef}日</span></div>
                    </div>
                    <div class="v39-stat-card" style="border-top:4px solid #10b981;">
                        <div class="v39-stat-card-header">訪問8時の過不足（${lm.h8Shortages.length}件）</div>
                        ${lifeH8ShortageHtml}
                    </div>
                </div>
            `;
            return;
        }

        // ============================================================
        // 4. 1階〜南 単体病棟「⑤集計データ」（2行構成・ST同等フォントサイズ・文言統一）
        // ============================================================
        const floorLabel = currentFloor ? currentFloor.replace('F', '階') : (appConfig.deptName || '');
        const wm = computeWardMetrics(appConfig.deptId || '1f', currentFloor || '1F', floorLabel, true);
        window.__latestAdjustedDailyReal = wm.dailyReal.slice();
        window.__latestAdjustedDailyWork = wm.dailyWork.slice();

        const wdWork = [], wdReal = [], holWork = [], holReal = [];
        for (let d = 0; d < NUM_DAYS; d++) {
            const di = dates[d];
            const isHol = di && (di.wIdx === 5 || di.wIdx === 6 || di.isHoliday);
            if (isHol) { holWork.push(wm.dailyWork[d]); holReal.push(wm.dailyReal[d]); }
            else { wdWork.push(wm.dailyWork[d]); wdReal.push(wm.dailyReal[d]); }
        }
        const wdW = calcRange(wdWork), wdR = calcRange(wdReal);
        const hlW = calcRange(holWork), hlR = calcRange(holReal);
        const allW = calcRange(wm.dailyWork), allR = calcRange(wm.dailyReal);

        const shortageHtml = wm.shortages.length > 0
            ? `<div class="v39-shortage-list">${wm.shortages.map(s => `<div>• ${escapeHtmlText(s)}</div>`).join('')}</div>`
            : (wm.hasGrid
                ? `<div style="color:#047857; font-weight:700; font-size:0.92rem; padding:6px 0;">✅ 全日程で過不足なし</div>`
                : `<div class="v40-stat-sub">勤務表作成後に表示されます</div>`);

        root.innerHTML = `
            <div class="v39-stats-section-title">🏥 ${escapeHtmlText(floorLabel)} 集計データ</div>
            <div class="v40-stats-row-3">
                <div class="v40-stat-card" style="border-top:4px solid #2563eb;">
                    <div class="v40-stat-card-header">平日の出勤人数・実数</div>
                    <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${wdW.min}〜${wdW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${wdW.diff})</span></div>
                    <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${wdR.min}〜${wdR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${wdR.diff})</span></div>
                    <div class="v40-stat-sub">月〜金（国民の祝日を除く）</div>
                </div>
                <div class="v40-stat-card" style="border-top:4px solid #dc2626;">
                    <div class="v40-stat-card-header">土日の出勤人数・実数</div>
                    <div class="v40-stat-line">合計出勤人数: <span class="v40-stat-big">${hlW.min}〜${hlW.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${hlW.diff})</span></div>
                    <div class="v40-stat-line">合計実数: <span class="v40-stat-big">${hlR.min}〜${hlR.max}名</span> <span class="v40-stat-sub">(ブレ幅 ${hlR.diff})</span></div>
                    <div class="v40-stat-sub">土曜日・日曜日・国民の祝日</div>
                </div>
                <div class="v40-stat-card" style="border-top:4px solid #64748b;">
                    <div class="v40-stat-card-header">ターム出勤人数・実数の平均</div>
                    <div class="v40-stat-line">出勤人数平均: <span class="v40-stat-big">${allW.avg}名</span></div>
                    <div class="v40-stat-line">実数平均: <span class="v40-stat-big">${allR.avg}名</span></div>
                    <div class="v40-stat-sub">当ターム全${NUM_DAYS}日間の1日あたり平均</div>
                </div>
            </div>
            <div class="v40-stats-row-3">
                <div class="v40-stat-card" style="border-top:4px solid #f59e0b;">
                    <div class="v40-stat-card-header">有休・リフ数</div>
                    <div class="v40-stat-line">有休使用数: <span class="v40-stat-big">${wm.paidCount}日</span></div>
                    <div class="v40-stat-line">リフ使用数: <span class="v40-stat-big">${wm.refCount}日</span></div>
                    <div class="v40-stat-sub">当タームの合計使用数</div>
                </div>
                <div class="v40-stat-card" style="border-top:4px solid #10b981;">
                    <div class="v40-stat-card-header">特殊勤務の過不足（${wm.shortages.length}件）</div>
                    ${shortageHtml}
                </div>
            </div>
        `;
    }

    function renderStatsDashboard(stats) {
        window.__latestAdjustedDailyReal = null;
        window.__latestAdjustedDailyWork = null;
        if (typeof renderCustomStatsDashboard === 'function') {
            renderCustomStatsDashboard(stats);
        }
        if (isLife) return; // 生活期は renderCustomStatsDashboard 内で2グラフ描画完結

        const hasSharedReal = Array.isArray(window.__latestAdjustedDailyReal) && window.__latestAdjustedDailyReal.length > 0;
        if ((!stats || !stats.daily || stats.daily.length === 0) && !hasSharedReal) {
            resetStatsDashboard();
            return;
        }

        const term = getTermInfo();
        const dates = term.dates;

        // --- 日別実数合計グラフ（ver.40.7: カード表示と完全に同一の補正後実数配列を共有し、100%一致を保証） ---
        const chartEl = document.getElementById('dailyWorkChart');
        if (chartEl) {
            let realVals;
            if (hasSharedReal) {
                realVals = window.__latestAdjustedDailyReal.map(v => Number((v || 0).toFixed(1)));
            } else {
                realVals = stats.daily.map((d) => {
                    const rw = d.combinedReal !== undefined ? d.combinedReal : (d.realWork !== undefined ? d.realWork : d.totalWork);
                    return Number((rw || 0).toFixed(1));
                });
            }
            const workVals = (Array.isArray(window.__latestAdjustedDailyWork) && window.__latestAdjustedDailyWork.length === realVals.length)
                ? window.__latestAdjustedDailyWork
                : realVals.map((_, i) => (stats && stats.daily && stats.daily[i]) ? stats.daily[i].totalWork : 0);
            const nonZeroVals = realVals.filter(v => v > 0);
            const allMin = nonZeroVals.length > 0 ? Math.min(...nonZeroVals) : 0;
            const allMax = nonZeroVals.length > 0 ? Math.max(...nonZeroVals) : 10;

            const minScale = isST
                ? Math.max(0, Math.floor(allMin - 1))
                : (isMaster ? Math.max(0, Math.floor(allMin - 3)) : Math.max(0, Math.floor(allMin - 1.5)));
            const maxScale = isST
                ? Math.ceil(allMax + 1)
                : (isMaster ? Math.ceil(allMax + 2) : Math.ceil(allMax + 1));
            const range = Math.max(1, maxScale - minScale);

            // 右上の縦目盛りバッジをテキスト一致で確実に更新！
            const chartCard = chartEl.closest('.toolbar-card');
            let scaleBadgeEl = document.getElementById('chartScaleBadge');
            if (!scaleBadgeEl && chartCard) {
                scaleBadgeEl = Array.from(chartCard.querySelectorAll('div, span')).find(el => el.children.length === 0 && el.textContent && el.textContent.includes('縦目盛り'));
            }
            if (scaleBadgeEl) {
                scaleBadgeEl.textContent = `縦目盛り: MAX ${maxScale}名 〜 MIN ${minScale}名`;
            }

            let chartHtml = '';
            realVals.forEach((dispReal, idx) => {
                const di = dates[idx];
                if (!di) return;
                const dWork = workVals[idx] !== undefined ? workVals[idx] : 0;
                let pct = 5;
                if (dispReal >= maxScale) {
                    pct = 100;
                } else if (dispReal >= minScale) {
                    pct = 10 + ((dispReal - minScale) / range) * 88;
                } else if (dispReal > 0 && minScale > 0) {
                    pct = Math.max(4, (dispReal / minScale) * 10);
                } else {
                    pct = 2;
                }
                pct = Math.min(100, Math.max(2, pct));

                let barColor = '#10b981'; // 平日: 緑
                let dayLabelColor = '#64748b';
                if (di.isHoliday || di.wIdx === 6) {
                    barColor = '#ef4444'; // 祝日・日曜: 赤
                    dayLabelColor = '#dc2626';
                } else if (di.wIdx === 5) {
                    barColor = '#0ea5e9'; // 土曜: 水色
                    dayLabelColor = '#0284c7';
                }

                const dayBadge = di.isHoliday ? '祝' : di.weekday;
                chartHtml += `
                    <div style="flex:1; display:flex; flex-direction:column; align-items:center; gap:3px;" title="${di.label} (${di.weekday})${di.isHoliday ? ' 祝日' : ''}: 合計実数 ${dispReal}名 (合計出勤人数 ${dWork}名 / スケール: ${minScale}〜${maxScale}名)">
                        <span style="font-size:0.65rem; font-weight:700; color:#1e293b; white-space:nowrap;"><span style="font-size:0.55rem; color:#475569; font-weight:600;">実数</span>${dispReal}</span>
                        <div style="width:100%; background:#f1f5f9; height:120px; border-radius:4px; display:flex; align-items:flex-end; position:relative;">
                            <div style="width:100%; background:${barColor}; height:${pct}%; border-radius:4px; transition:height 0.3s;"></div>
                        </div>
                        <span style="font-size:0.62rem; font-weight:700; color:${dayLabelColor}; white-space:nowrap;">${di.label}</span>
                        <span style="font-size:0.62rem; color:${dayLabelColor};">${dayBadge}</span>
                    </div>
                `;
            });
            chartEl.innerHTML = chartHtml;
        }
    }

    const errorModal = document.getElementById('errorModal');
    const errorListEl = document.getElementById('errorList');
    const closeModalBtn = document.getElementById('closeModalBtn');

    function showErrorModal(errors, options = {}) {
        if (!errorModal || !errorListEl) {
            alert(errors.join('\n'));
            return;
        }
        const titleEl = document.getElementById('errorModalTitle');
        const subtitleEl = document.getElementById('errorModalSubtitle');
        const descEl = document.getElementById('errorModalDesc');
        const forceSolveBtn = document.getElementById('forceSolveBtn');
        const forceAssignSpecialBtn = document.getElementById('forceAssignSpecialBtn');

        if (titleEl) titleEl.textContent = options.title || '制約の指摘・エラー検知';
        if (subtitleEl) subtitleEl.textContent = options.subtitle || '制約条件または入力枠に違反・指摘箇所があります。該当セルは青い網掛けで表示されています。';
        if (descEl) descEl.textContent = options.desc || '内容をご確認の上、勤務表を修正してください。あえてこのまま進める場合は「無視して進む」ボタンを選択できます。';

        if (forceSolveBtn) {
            if (options.onForceSolve) {
                forceSolveBtn.style.display = 'inline-block';
                forceSolveBtn.onclick = () => {
                    errorModal.classList.remove('open');
                    options.onForceSolve();
                };
            } else {
                forceSolveBtn.style.display = 'none';
                forceSolveBtn.onclick = null;
            }
        }

        if (forceAssignSpecialBtn) {
            if (options.onForceSpecial) {
                forceAssignSpecialBtn.style.display = 'inline-block';
                forceAssignSpecialBtn.onclick = () => {
                    errorModal.classList.remove('open');
                    options.onForceSpecial();
                };
            } else {
                forceAssignSpecialBtn.style.display = 'none';
                forceAssignSpecialBtn.onclick = null;
            }
        }

        errorListEl.innerHTML = errors.map(err => `<li class="error-item">⚠️ ${err}</li>`).join('');
        errorModal.classList.add('open');
    }

    if (closeModalBtn) {
        closeModalBtn.addEventListener('click', () => {
            errorModal.classList.remove('open');
        });
    }

    // ==========================================
    // 事前希望事項（赤字）修正確認ポップアップ制御
    // ==========================================
    let pendingFixedEdit = null;

    function showConfirmEditFixedModal(info, onProceed) {
        const modal = document.getElementById('confirmEditFixedModal');
        if (!modal) {
            onProceed();
            return;
        }
        const staffEl = document.getElementById('confirmEditStaffName');
        const dateEl = document.getElementById('confirmEditDateLabel');
        const oldEl = document.getElementById('confirmEditOldSym');
        const newEl = document.getElementById('confirmEditNewSym');

        if (staffEl) staffEl.textContent = info.staffName || `スタッフ No.${info.staffId}`;
        if (dateEl) dateEl.textContent = info.dateLabel || `${info.dayIndex + 1}日目`;
        if (oldEl) oldEl.textContent = info.oldSym || '(空欄)';
        if (newEl) newEl.textContent = info.newSym || '(消去)';

        pendingFixedEdit = onProceed;
        modal.classList.add('open');
    }

    function closeConfirmEditFixedModal() {
        const modal = document.getElementById('confirmEditFixedModal');
        if (modal) modal.classList.remove('open');
        pendingFixedEdit = null;
    }

    const confirmEditProceedBtn = document.getElementById('confirmEditProceedBtn');
    if (confirmEditProceedBtn) {
        confirmEditProceedBtn.addEventListener('click', () => {
            if (pendingFixedEdit) {
                const fn = pendingFixedEdit;
                pendingFixedEdit = null;
                fn();
            }
            closeConfirmEditFixedModal();
        });
    }

    const confirmEditCancelBtn = document.getElementById('confirmEditCancelBtn');
    if (confirmEditCancelBtn) {
        confirmEditCancelBtn.addEventListener('click', () => {
            closeConfirmEditFixedModal();
        });
    }

    const confirmEditModalEl = document.getElementById('confirmEditFixedModal');
    if (confirmEditModalEl) {
        confirmEditModalEl.addEventListener('click', (e) => {
            if (e.target === confirmEditModalEl) {
                closeConfirmEditFixedModal();
            }
        });
    }

    const sampleBtn = document.getElementById('loadSampleBtn');
    if (sampleBtn) {
        sampleBtn.addEventListener('click', () => {
            pushHistory();
            loadSampleData();
            showToast('🎲 サンプルデータを投入しました（「↩ 戻る」で元に戻せます）');
        });
    }

    const conflictBtn = document.getElementById('loadConflictBtn');
    if (conflictBtn) {
        conflictBtn.addEventListener('click', () => {
            pushHistory();
            loadConflictSampleData();
        });
    }

    const clearAllBtn = document.getElementById('clearAllBtn');
    if (clearAllBtn) {
        clearAllBtn.addEventListener('click', () => {
            if (confirm('すべての事前入力枠（希望休・備考等）をクリアしますか？（※スタッフ氏名・役職・所属設定は保持されます）')) {
                pushHistory();
                clearConflictHighlights();
                loadStaffMaster();
                staffList.forEach(s => {
                    enforceRoleExclusivity(s);
                    s.remarks = '';
                    s.prevDays = new Array(7).fill('');
                    s.days = new Array(NUM_DAYS).fill('');
                });
                autoAssignedRefKeys.clear();
                autoAssignedStaffIds.clear();
                lastSolveResult = null;
                lastScheduler = null;
                clearOutputTables();
                renderInputTable();
                saveCurrentTermToStorage();
                pushStateToCloud(false);
                showToast('🧹 事前入力枠を全消去しました（「↩ 戻る」で元に戻せます）');
            }
        });
    }

    // ★ 入力シート内の「⚡ 勤務表を自動生成する」ボタン連携
    const inputSolveBtn = document.getElementById('inputSolveBtn');
    if (inputSolveBtn && solveBtn) {
        inputSolveBtn.addEventListener('click', () => {
            solveBtn.click();
        });
    }

    // ★ 入力シート内の「🧹 全消去」ボタン連携
    const inputClearBtn = document.getElementById('inputClearBtn');
    if (inputClearBtn && clearAllBtn) {
        inputClearBtn.addEventListener('click', () => {
            clearAllBtn.click();
        });
    }

    // ★ 戻る（Undo） / やり直す（Redo） ボタンイベント
    const undoBtn = document.getElementById('undoBtn');
    if (undoBtn) undoBtn.addEventListener('click', undo);

    const headerUndoBtn = document.getElementById('headerUndoBtn');
    if (headerUndoBtn) headerUndoBtn.addEventListener('click', undo);

    const outputUndoBtn = document.getElementById('outputUndoBtn');
    if (outputUndoBtn) outputUndoBtn.addEventListener('click', undo);

    const checkUndoBtn = document.getElementById('checkUndoBtn');
    if (checkUndoBtn) checkUndoBtn.addEventListener('click', undo);

    const redoBtn = document.getElementById('redoBtn');
    if (redoBtn) redoBtn.addEventListener('click', redo);

    const outputRedoBtn = document.getElementById('outputRedoBtn');
    if (outputRedoBtn) outputRedoBtn.addEventListener('click', redo);

    const checkRedoBtn = document.getElementById('checkRedoBtn');
    if (checkRedoBtn) checkRedoBtn.addEventListener('click', redo);

    // ★ 左右スクロールナビゲーションボタン（入力シート・出力シート共通）
    document.querySelectorAll('.scroll-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const targetId = btn.dataset.target;
            const dir = btn.dataset.dir;
            const wrapper = document.getElementById(targetId);
            if (!wrapper) return;
            const scrollDistance = Math.max(320, Math.floor(wrapper.clientWidth * 0.65));
            wrapper.scrollBy({
                left: dir === 'left' ? -scrollDistance : scrollDistance,
                behavior: 'smooth'
            });
        });
    });

    // ★ キーボードショートカット (Ctrl+Z: 戻る / Ctrl+Y: やり直す)
    document.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
            // テキスト入力欄にフォーカスがある時はブラウザ標準の文字Undoに委ねる
            return;
        }

        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            undo();
        } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
            e.preventDefault();
            redo();
        }
    });

    // トースト通知関数
    function showToast(message, type = 'success') {
        let toast = document.getElementById('appToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'appToast';
            toast.className = 'app-toast';
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.className = `app-toast show ${type}`;
        setTimeout(() => {
            toast.className = 'app-toast';
        }, 3500);
    }

    // 列インデックス (0 = A, 2 = C, 29 = AD, etc.) からExcel列名 (A, B, C, ..., AD) を取得
    function getExcelColName(colIdx) {
        let name = '';
        let num = colIdx + 1;
        while (num > 0) {
            let mod = (num - 1) % 26;
            name = String.fromCharCode(65 + mod) + name;
            num = Math.floor((num - mod) / 26);
        }
        return name;
    }

    // 1. ★ Excel用出勤カウント数式ジェネレーター（共通関数）
    function makeWorkCountFormula(rngStr) {
        return `COUNTIF(${rngStr},"○")+COUNTIF(${rngStr},"〇")+COUNTIF(${rngStr},"◯")+COUNTIF(${rngStr},"出")+COUNTIF(${rngStr},"早")+COUNTIF(${rngStr},"遅")+COUNTIF(${rngStr},"E")+COUNTIF(${rngStr},"8時")+COUNTIF(${rngStr},"ハヤ")+COUNTIF(${rngStr},"オソ")+COUNTIF(${rngStr},"イブ")+0.5*(COUNTIF(${rngStr},"○/休")+COUNTIF(${rngStr},"〇/休")+COUNTIF(${rngStr},"休/○")+COUNTIF(${rngStr},"休/〇")+COUNTIF(${rngStr},"○/有")+COUNTIF(${rngStr},"〇/有")+COUNTIF(${rngStr},"有/○")+COUNTIF(${rngStr},"有/〇"))`;
    }

    // ★ Excel出力用HTMLテーブル生成（エクスポート・コピペ共通：A列Noなし、列幅・行高・全集計行・ST挿入自動追従数式）
    function generateExcelTableHtml(grid, stats) {
        const term = getTermInfo();

        const borderThin = 'border:0.5pt solid #cbd5e1;';
        const borderThickR = 'border-right:2pt solid #475569;';
        const borderMediumR = 'border-right:1.5pt solid #64748b;';
        const borderThickB = 'border-bottom:2pt solid #475569;';

        const validStaffIndices = [];
        for (let s = 0; s < NUM_STAFF; s++) {
            if (!staffList[s].isUnused) validStaffIndices.push(s);
        }

        const startRow = 4;
        const endRow = startRow + validStaffIndices.length - 1;
        const stStartRow = endRow + 1; // 48名構成なら52行目（STが挟まれる開始行）

        // セクション別範囲（PT A, PT B, OT A, OT B）の開始・終了行番号を計算
        let ptAStart = startRow, ptAEnd = startRow;
        let ptBStart = startRow, ptBEnd = startRow;
        let otAStart = startRow, otAEnd = startRow;
        let otBStart = startRow, otBEnd = startRow;

        validStaffIndices.forEach((s, outIdx) => {
            const rowNum = startRow + outIdx;
            const sec = staffList[s].section;
            if (sec === 'PT A') {
                if (ptAStart === startRow && outIdx !== 0 && staffList[validStaffIndices[0]].section !== 'PT A') ptAStart = rowNum;
                ptAEnd = rowNum;
            } else if (sec === 'PT B') {
                if (ptBStart === startRow) ptBStart = rowNum;
                ptBEnd = rowNum;
            } else if (sec === 'OT A') {
                if (otAStart === startRow) otAStart = rowNum;
                otAEnd = rowNum;
            } else if (sec === 'OT B') {
                if (otBStart === startRow) otBStart = rowNum;
                otBEnd = rowNum;
            }
        });
        if (ptAEnd === startRow && validStaffIndices.length >= 48) {
            ptAStart = 4; ptAEnd = 15;
            ptBStart = 16; ptBEnd = 27;
            otAStart = 28; otAEnd = 39;
            otBStart = 40; otBEnd = 51;
        }

        let tableHtml = `<table style="border-collapse:collapse; font-family:'Meiryo', 'Yu Gothic', sans-serif; font-size:10pt; border:2pt solid #475569;">
<colgroup>
  <col style="width:175px;">
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            tableHtml += `  <col style="width:115px;">\n`;
        }
        tableHtml += `  <col style="width:105px;">
  <col style="width:105px;">
  <col style="width:105px;">
  <col style="width:75px;">
  <col style="width:75px;">
  <col style="width:75px;">
  <col style="width:75px;">
  <col style="width:75px;">
</colgroup>
<thead>
  <tr style="height:35px;">
    <th rowspan="2" style="width:175px; min-width:175px; max-width:175px; background-color:#f1f5f9; font-weight:bold; ${borderThin} ${borderThickR} ${borderThickB} text-align:center;">氏名</th>
    <th colspan="${NUM_DAYS}" style="background-color:#f8fafc; color:#1e293b; font-weight:bold; font-size:11pt; ${borderThin} ${borderThickR} ${borderThickB} text-align:center;">${term.title}</th>
    <th colspan="8" style="background-color:#e0f2fe; color:#0369a1; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">勤務・休暇 集計</th>
  </tr>
  <tr style="height:35px;">
`;

        for (let d = 0; d < NUM_DAYS; d++) {
            const di = term.dates[d];
            const bg = di.wIdx === 5 ? '#e0f2fe' : (di.wIdx === 6 || di.isHoliday ? '#ffe4e6' : '#f1f5f9');
            const col = di.wIdx === 5 ? '#0284c7' : (di.wIdx === 6 || di.isHoliday ? '#e11d48' : '#1e293b');
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            tableHtml += `    <th style="width:115px; min-width:115px; max-width:115px; background-color:${bg}; color:${col}; font-weight:bold; ${borderThin} ${rightBorder} ${borderThickB} text-align:center;">${di.label}<br><small>${di.weekday}</small></th>\n`;
        }

        tableHtml += `    <th style="width:105px; background-color:#f1f5f9; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">出勤</th>
    <th style="width:105px; background-color:#f1f5f9; color:#000000; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">公休</th>
    <th style="width:105px; background-color:#f1f5f9; color:#000000; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">有休</th>
    <th style="width:75px; background-color:#f1f5f9; color:#000000; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">リフ</th>
    <th style="width:75px; min-width:75px; max-width:75px; background-color:#f1f5f9; color:#334155; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">早</th>
    <th style="width:75px; min-width:75px; max-width:75px; background-color:#f1f5f9; color:#334155; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">遅</th>
    <th style="width:75px; min-width:75px; max-width:75px; background-color:#f1f5f9; color:#334155; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">E</th>
    <th style="width:75px; min-width:75px; max-width:75px; background-color:#f1f5f9; color:#334155; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">8時</th>
  </tr>
</thead>
<tbody>
`;

        validStaffIndices.forEach((s, outIdx) => {
            const staff = staffList[s];
            const isLast = (outIdx === validStaffIndices.length - 1);
            const rowBottom = isLast ? borderThickB : '';

            tableHtml += `  <tr style="height:33px;">\n`;
            tableHtml += `    <td style="width:175px; min-width:175px; max-width:175px; height:33px; text-align:left; font-weight:bold; ${borderThin} ${borderThickR} ${rowBottom} padding-left:8px;">${staff.name}</td>\n`;

            for (let d = 0; d < NUM_DAYS; d++) {
                const cell = (grid && grid[s] && grid[s][d]) ? grid[s][d] : { symbol: '', isFixed: false };
                let rawSym = cell.symbol || '';
                let sym = rawSym.replace(/[◦•･◯○●]/g, '〇');
                const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
                if (cell.isFixed) {
                    tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:33px; color:#DC2626 !important; font-weight:bold !important; background-color:transparent !important; ${borderThin} ${rightBorder} ${rowBottom} text-align:center; mso-number-format:'\\@';"><b style="color:#DC2626;">${sym}</b></td>\n`;
                } else {
                    tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:33px; color:#1E293B !important; font-weight:normal; ${borderThin} ${rightBorder} ${rowBottom} text-align:center; mso-number-format:'\\@';">${sym}</td>\n`;
                }
            }

            const rowNum = startRow + outIdx;
            const rng = `B${rowNum}:AC${rowNum}`;

            const fWork = `=${makeWorkCountFormula(rng)}`;
            const fOff = `=COUNTIF(${rng},"休")+0.5*(COUNTIF(${rng},"○/休")+COUNTIF(${rng},"〇/休")+COUNTIF(${rng},"休/○")+COUNTIF(${rng},"休/〇"))`;
            const fPaid = `=COUNTIF(${rng},"有")+0.5*(COUNTIF(${rng},"○/有")+COUNTIF(${rng},"〇/有")+COUNTIF(${rng},"有/○")+COUNTIF(${rng},"有/〇"))`;
            const fRef = `=COUNTIF(${rng},"上1")+COUNTIF(${rng},"上2")+COUNTIF(${rng},"上3")+COUNTIF(${rng},"上4")+COUNTIF(${rng},"上5")+COUNTIF(${rng},"下1")+COUNTIF(${rng},"下2")+COUNTIF(${rng},"下3")`;
            const fEarly = `=COUNTIF(${rng},"早")`;
            const fLate = `=COUNTIF(${rng},"遅")`;
            const fEve = `=COUNTIF(${rng},"E")`;
            const fH8 = `=COUNTIF(${rng},"8時")`;

            tableHtml += `    <td style="width:105px; height:33px; font-weight:bold; ${borderThin} ${rowBottom} text-align:center;">${fWork}</td>
    <td style="width:105px; height:33px; font-weight:bold; color:#000000; ${borderThin} ${rowBottom} text-align:center;">${fOff}</td>
    <td style="width:105px; height:33px; font-weight:bold; color:#000000; background-color:transparent; ${borderThin} ${rowBottom} text-align:center;">${fPaid}</td>
    <td style="width:75px; height:33px; font-weight:bold; color:#000000; ${borderThin} ${rowBottom} text-align:center;">${fRef}</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:33px; font-weight:bold; color:#334155; ${borderThin} ${rowBottom} text-align:center;">${fEarly}</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:33px; font-weight:bold; color:#334155; ${borderThin} ${rowBottom} text-align:center;">${fLate}</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:33px; font-weight:bold; color:#334155; ${borderThin} ${rowBottom} text-align:center;">${fEve}</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:33px; font-weight:bold; color:#334155; ${borderThin} ${rowBottom} text-align:center;">${fH8}</td>
  </tr>\n`;
        });

        tableHtml += `</tbody>\n<tfoot>\n`;

        // 1. 出勤人数合計（行高38px固定）
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; ${borderThin} ${borderThickR} border-bottom:1pt solid #64748b; font-weight:bold; text-align:center;">出勤人数合計</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fDayWork = `=${makeWorkCountFormula(`INDIRECT("${col}$4:${col}"&(ROW()-1))`)}`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:1pt solid #64748b; text-align:center;">${fDayWork}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; font-weight:bold; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AD$4:AD"&(ROW()-1)))</td>
    <td style="width:105px; height:38px; font-weight:bold; color:#000000; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AE$4:AE"&(ROW()-1)))</td>
    <td style="width:105px; height:38px; font-weight:bold; color:#000000; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AF$4:AF"&(ROW()-1)))</td>
    <td style="width:75px; height:38px; font-weight:bold; color:#000000; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AG$4:AG"&(ROW()-1)))</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:38px; font-weight:bold; color:#334155; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AH$4:AH"&(ROW()-1)))</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:38px; font-weight:bold; color:#334155; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AI$4:AI"&(ROW()-1)))</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:38px; font-weight:bold; color:#334155; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AJ$4:AJ"&(ROW()-1)))</td>
    <td style="width:75px; min-width:75px; max-width:75px; height:38px; font-weight:bold; color:#334155; ${borderThin} border-bottom:1pt solid #64748b; text-align:center;">=SUM(INDIRECT("AK$4:AK"&(ROW()-1)))</td>
  </tr>
`;

        // 2. 実数合計（行高38px固定）
        const realRowIdx = endRow + 2;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; font-weight:bold; text-align:center;">実数合計</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const offset = (dayOffsets && dayOffsets[d]) ? dayOffsets[d] : 0;
            const fReal = (offset > 0) ? `=INDIRECT("${col}"&(ROW()-1))-(${offset})` : `=INDIRECT("${col}"&(ROW()-1))`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fReal}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${realRowIdx}:AC${realRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 3. PT A 出勤
        const ptARowIdx = endRow + 3;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">PT A 出勤</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fPtA = `=${makeWorkCountFormula(`${col}$${ptAStart}:${col}$${ptAEnd}`)}`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fPtA}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${ptARowIdx}:AC${ptARowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 4. OT A 出勤
        const otARowIdx = endRow + 4;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">OT A 出勤</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fOtA = `=${makeWorkCountFormula(`${col}$${otAStart}:${col}$${otAEnd}`)}`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fOtA}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#ea580c; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${otARowIdx}:AC${otARowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 5. PT B 出勤
        const ptBRowIdx = endRow + 5;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">PT B 出勤</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fPtB = `=${makeWorkCountFormula(`${col}$${ptBStart}:${col}$${ptBEnd}`)}`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fPtB}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${ptBRowIdx}:AC${ptBRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 6. OT B 出勤
        const otBRowIdx = endRow + 6;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">OT B 出勤</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fOtB = `=${makeWorkCountFormula(`${col}$${otBStart}:${col}$${otBEnd}`)}`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fOtB}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#1d4ed8; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${otBRowIdx}:AC${otBRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 7. ST 出勤（51と52の間にSTが挟まれた場合に自動追従・集計）
        const stRowIdx = endRow + 7;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#ec4899; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">ST 出勤</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fSt = `=IF((ROW()-7)<${stStartRow},0,${makeWorkCountFormula(`INDIRECT("${col}\$${stStartRow}:${col}"&(ROW()-7))`)} )`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#ec4899; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fSt}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#ec4899; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${stRowIdx}:AC${stRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 8. 早番
        const earlyRowIdx = endRow + 8;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">早番</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fEarly = `=COUNTIF(INDIRECT("${col}$4:${col}"&(ROW()-8)),"早")`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fEarly}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#334155; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${earlyRowIdx}:AC${earlyRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 9. 遅番
        const lateRowIdx = endRow + 9;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">遅番</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fLate = `=COUNTIF(INDIRECT("${col}$4:${col}"&(ROW()-9)),"遅")`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fLate}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#334155; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${lateRowIdx}:AC${lateRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 10. E
        const eveRowIdx = endRow + 10;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${borderThickR} border-bottom:0.5pt solid #cbd5e1; text-align:center;">E</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fEve = `=COUNTIF(INDIRECT("${col}$4:${col}"&(ROW()-10)),"E")`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${rightBorder} border-bottom:0.5pt solid #cbd5e1; text-align:center;">${fEve}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#334155; font-weight:bold; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center;">=SUM(B${eveRowIdx}:AC${eveRowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} border-bottom:0.5pt solid #cbd5e1; text-align:center; color:#94a3b8;">-</td>
  </tr>
`;

        // 11. 8時
        const h8RowIdx = endRow + 11;
        tableHtml += `  <tr style="height:38px; background-color:#ffffff;">
    <th style="width:175px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${borderThickR} ${borderThickB} text-align:center;">8時</th>
`;
        for (let d = 0; d < NUM_DAYS; d++) {
            const col = getExcelColName(d + 1);
            const rightBorder = ((d + 1) === NUM_DAYS) ? borderThickR : (((d + 1) % 7 === 0) ? borderMediumR : '');
            const fH8 = `=COUNTIF(INDIRECT("${col}$4:${col}"&(ROW()-11)),"8時")`;
            tableHtml += `    <td style="width:115px; min-width:115px; max-width:115px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${rightBorder} ${borderThickB} text-align:center;">${fH8}</td>\n`;
        }
        tableHtml += `    <td style="width:105px; height:38px; color:#334155; font-weight:bold; ${borderThin} ${borderThickB} text-align:center;">=SUM(B${h8RowIdx}:AC${h8RowIdx})</td>
    <td colspan="7" style="height:38px; ${borderThin} ${borderThickB}; text-align:center; color:#94a3b8;">-</td>
  </tr>
</tfoot>
</table>`;

        return tableHtml;
    }

    // 2. ★ Excel貼り付け用コピー処理（安全フェイルセーフ対応）
    // ★ マスターテーブル「⚡ 平日ブレ最小化」「⚡ 休日ブレ最小化」ボタンイベント登録
    const masterBalanceWeekdayBtn = document.getElementById('masterBalanceWeekdayBtn');
    if (masterBalanceWeekdayBtn) {
        masterBalanceWeekdayBtn.addEventListener('click', handleMasterBalanceWeekday);
    }
    const masterBalanceWeekdayBtnStats = document.getElementById('masterBalanceWeekdayBtnStats');
    if (masterBalanceWeekdayBtnStats) {
        masterBalanceWeekdayBtnStats.addEventListener('click', handleMasterBalanceWeekday);
    }
    const masterBalanceWeekendBtn = document.getElementById('masterBalanceWeekendBtn') || document.getElementById('masterBalanceWeekendOffBtn');
    if (masterBalanceWeekendBtn) {
        masterBalanceWeekendBtn.addEventListener('click', handleMasterBalanceWeekend);
    }
    const masterBalanceWeekendBtnStats = document.getElementById('masterBalanceWeekendBtnStats') || document.getElementById('masterBalanceWeekendOffBtnStats');
    if (masterBalanceWeekendBtnStats) {
        masterBalanceWeekendBtnStats.addEventListener('click', handleMasterBalanceWeekend);
    }
    const copyForExcelBtn = document.getElementById('copyForExcelBtn');
    if (copyForExcelBtn) {
        copyForExcelBtn.addEventListener('click', () => {
            safeCopyForExcel();
        });
    }

    const checkCopyForExcelBtn = document.getElementById('checkCopyForExcelBtn');
    if (checkCopyForExcelBtn) {
        checkCopyForExcelBtn.addEventListener('click', () => {
            safeCopyForExcel();
        });
    }

    function safeCopyForExcel() {
        try {
            let gridToCopy = null;
            let statsToCopy = null;

            if (lastSolveResult && lastSolveResult.grid) {
                gridToCopy = lastSolveResult.grid;
                statsToCopy = lastSolveResult.stats;
            } else if (lastScheduler && lastScheduler.grid) {
                gridToCopy = lastScheduler.grid;
                statsToCopy = lastScheduler.calculateStats();
            } else {
                const term = getTermInfo();

                const stdVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                const scheduler = new ShiftScheduler(staffList, {
                    standardHolidays: stdVal,
                    dates: term.dates,
                    dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                    isST: isST,
                    isSouth: isSouth,
                    isLife: isLife,
                    lifeDailyWork: getLinkedLifeDailyWork(),
                    stDailyWork: getLinkedSTDailyWork(),
                    stDailyHeadCount: getLinkedSTDailyHeadCount(),
                    stDailyFtWork: getLinkedSTDailyFtWork(),
                    stDailyEarly: getLinkedSTDailyEarly(),
                    stDailyLate: getLinkedSTDailyLate(),
                    stDailyEve: getLinkedSTDailyEve(),
                    stFloorFtCount: getLinkedSTFloorFtCount()
                });
                gridToCopy = scheduler.grid;
                statsToCopy = scheduler.calculateStats();
            }

            copyForExcel(gridToCopy, statsToCopy);
        } catch (err) {
            console.error('コピーエラー:', err);
            showToast('⚠️ コピー中にエラーが発生しました: ' + err.message);
        }
    }

    function copyForExcel(grid, stats) {
        const tableHtml = generateExcelTableHtml(grid, stats);
        try {
            const blobHtml = new Blob([tableHtml], { type: 'text/html' });
            const blobText = new Blob([tableHtml.replace(/<[^>]+>/g, '\t')], { type: 'text/plain' });
            const item = new ClipboardItem({
                'text/html': blobHtml,
                'text/plain': blobText
            });

            navigator.clipboard.write([item]).then(() => {
                showToast('📋 コピー完了！Excelを開いて Ctrl + V で貼り付けてください（列幅固定・赤字太字・自動計算数式がそのまま反映されます）');
            }).catch(err => {
                fallbackCopyText(tableHtml);
            });
        } catch (e) {
            fallbackCopyText(tableHtml);
        }
    }



    // ==========================================
    // 3. ★ スタッフ入力用 空白勤務表 (.xlsx) のダウンロード（プルダウン付き）
    // ==========================================
    // ZIPアーカイブ生成用 CRC32 テーブル
    const zipCrcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
        }
        zipCrcTable[n] = c;
    }
    function calcZipCrc32(buf) {
        let crc = 0xFFFFFFFF;
        for (let i = 0; i < buf.length; i++) {
            crc = (crc >>> 8) ^ zipCrcTable[(crc ^ buf[i]) & 0xFF];
        }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    // 純粋なJavaScript（外部ライブラリゼロ）によるZIPアーカイブ（Store非圧縮）生成
    function createZipUint8Array(files) {
        const textEncoder = new TextEncoder();
        const fileEntries = files.map(f => {
            const nameBytes = textEncoder.encode(f.name);
            const dataBytes = (typeof f.data === 'string') ? textEncoder.encode(f.data) : f.data;
            return {
                name: f.name,
                nameBytes,
                dataBytes,
                crc: calcZipCrc32(dataBytes),
                size: dataBytes.length
            };
        });

        let localHeadersSize = 0;
        fileEntries.forEach(f => {
            f.offset = localHeadersSize;
            localHeadersSize += 30 + f.nameBytes.length + f.size;
        });

        let centralDirSize = 0;
        fileEntries.forEach(f => {
            centralDirSize += 46 + f.nameBytes.length;
        });

        const totalSize = localHeadersSize + centralDirSize + 22;
        const buf = new Uint8Array(totalSize);
        const view = new DataView(buf.buffer);
        let pos = 0;

        // Local headers & Data
        fileEntries.forEach(f => {
            view.setUint32(pos, 0x04034b50, true); pos += 4;
            view.setUint16(pos, 20, true); pos += 2;
            view.setUint16(pos, 0x0800, true); pos += 2; // UTF-8
            view.setUint16(pos, 0, true); pos += 2; // store (0)
            view.setUint16(pos, 0x4a21, true); pos += 2;
            view.setUint16(pos, 0x5894, true); pos += 2;
            view.setUint32(pos, f.crc, true); pos += 4;
            view.setUint32(pos, f.size, true); pos += 4;
            view.setUint32(pos, f.size, true); pos += 4;
            view.setUint16(pos, f.nameBytes.length, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            buf.set(f.nameBytes, pos); pos += f.nameBytes.length;
            buf.set(f.dataBytes, pos); pos += f.size;
        });

        // Central Directory
        const cdOffset = pos;
        fileEntries.forEach(f => {
            view.setUint32(pos, 0x02014b50, true); pos += 4;
            view.setUint16(pos, 20, true); pos += 2;
            view.setUint16(pos, 20, true); pos += 2;
            view.setUint16(pos, 0x0800, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            view.setUint16(pos, 0x4a21, true); pos += 2;
            view.setUint16(pos, 0x5894, true); pos += 2;
            view.setUint32(pos, f.crc, true); pos += 4;
            view.setUint32(pos, f.size, true); pos += 4;
            view.setUint32(pos, f.size, true); pos += 4;
            view.setUint16(pos, f.nameBytes.length, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            view.setUint16(pos, 0, true); pos += 2;
            view.setUint32(pos, 0, true); pos += 4;
            view.setUint32(pos, f.offset, true); pos += 4;
            buf.set(f.nameBytes, pos); pos += f.nameBytes.length;
        });

        // End of Central Directory (EOCD)
        view.setUint32(pos, 0x06054b50, true); pos += 4;
        view.setUint16(pos, 0, true); pos += 2;
        view.setUint16(pos, 0, true); pos += 2;
        view.setUint16(pos, fileEntries.length, true); pos += 2;
        view.setUint16(pos, fileEntries.length, true); pos += 2;
        view.setUint32(pos, centralDirSize, true); pos += 4;
        view.setUint32(pos, cdOffset, true); pos += 4;
        view.setUint16(pos, 0, true); pos += 2;

        return buf;
    }

    // 列番号（1-based）からExcel列記号（A, B, ..., Z, AA, ..., AM）への変換
    function toColLetter(colIdx) {
        let temp = colIdx;
        let letter = '';
        while (temp > 0) {
            let rem = (temp - 1) % 26;
            letter = String.fromCharCode(65 + rem) + letter;
            temp = Math.floor((temp - 1) / 26);
        }
        return letter;
    }

    // スタッフ入力用 空白勤務表 (.xlsx) のダウンロード実行
    const downloadBlankTemplateBtn = document.getElementById('downloadBlankTemplateBtn');
    if (downloadBlankTemplateBtn) {
        downloadBlankTemplateBtn.addEventListener('click', () => {
            downloadBlankXlsx();
        });
    }

    function downloadBlankXlsx() {
        if (isST) {
            downloadBlankXlsxForST();
            return;
        }
        const term = getTermInfo();

        const numDays = term.dates.length;
        const floorPrefix = (function() {
            if (window.APP_CONFIG) {
                if (window.APP_CONFIG.deptId === '1f' || window.APP_CONFIG.floor === '1F') return '1階';
                if (window.APP_CONFIG.deptId === '2f' || window.APP_CONFIG.floor === '2F') return '2階';
                if (window.APP_CONFIG.deptId === '3f' || window.APP_CONFIG.floor === '3F') return '3階';
                if (window.APP_CONFIG.deptId === 'south' || window.APP_CONFIG.floor === '南') return '南';
                if (window.APP_CONFIG.deptName) {
                    if (window.APP_CONFIG.deptName.includes('1階')) return '1階';
                    if (window.APP_CONFIG.deptName.includes('2階')) return '2階';
                    if (window.APP_CONFIG.deptName.includes('3階')) return '3階';
                    if (window.APP_CONFIG.deptName.includes('南')) return '南';
                }
            }
            const path = window.location.pathname;
            if (path.includes('1f') || path.includes('1階')) return '1階';
            if (path.includes('2f') || path.includes('2階')) return '2階';
            if (path.includes('3f') || path.includes('3階')) return '3階';
            if (path.includes('south') || path.includes('南')) return '南';
            return currentFloor ? (currentFloor === '南' ? '南' : `${currentFloor.replace('F', '階')}`) : '';
        })();
        const title = `${floorPrefix}${term.first.m}月${term.first.day}日～${term.last.m}月${term.last.day}日 スタッフ希望勤務入力シート（希望勤務はプルダウンから選択してください）`;

        const lastDayCol = toColLetter(2 + numDays); // 28日: AD(列30), 29日: AE(列31)
        const colOff = toColLetter(3 + numDays);    // 28日: AE(列31), 29日: AF(列32)
        const colPaid = toColLetter(4 + numDays);   // 28日: AF(列32), 29日: AG(列33)
        const colRemarks = toColLetter(5 + numDays);// 28日: AG(列33), 29日: AH(列34)

        const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

        const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

        const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="希望入力シート" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

        const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

        const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="11"/><name val="游ゴシック"/></font>
    <font><b/><sz val="11"/><name val="游ゴシック"/></font>
    <font><b/><sz val="12"/><name val="游ゴシック"/><color rgb="1E293B"/></font>
    <font><b/><sz val="11"/><name val="游ゴシック"/><color rgb="DC2626"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="EFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FEF2F2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F0FDF4"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/></border>
    <border>
      <left style="thin"><color rgb="CBD5E1"/></left>
      <right style="thin"><color rgb="CBD5E1"/></right>
      <top style="thin"><color rgb="CBD5E1"/></top>
      <bottom style="thin"><color rgb="CBD5E1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

        // sheet1.xml の組み立て
        let sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="5" customWidth="1"/>
    <col min="2" max="2" width="16" customWidth="1"/>
    <col min="3" max="${2 + numDays}" width="6" customWidth="1"/>
    <col min="${3 + numDays}" max="${4 + numDays}" width="11" customWidth="1"/>
    <col min="${5 + numDays}" max="${5 + numDays}" width="162" customWidth="1"/>
  </cols>
  <sheetData>
    <row r="1" ht="24" customHeight="1">
      <c r="A1" s="1" t="inlineStr"><is><t>${title}</t></is></c>
    </row>
    <row r="2" ht="22" customHeight="1">
      <c r="A2" s="2" t="inlineStr"><is><t>No</t></is></c>
      <c r="B2" s="2" t="inlineStr"><is><t>氏名</t></is></c>`;

        // 日付ヘッダー (C2〜)
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const colLetter = toColLetter(3 + d);
            const dateStr = `${di.m}/${di.day}`;
            sheet1 += `\n      <c r="${colLetter}2" s="2" t="inlineStr"><is><t>${dateStr}</t></is></c>`;
        }
        sheet1 += `\n      <c r="${colOff}2" s="2" t="inlineStr"><is><t>希望休数</t></is></c>`;
        sheet1 += `\n      <c r="${colPaid}2" s="2" t="inlineStr"><is><t>希望有休数</t></is></c>`;
        sheet1 += `\n      <c r="${colRemarks}2" s="2" t="inlineStr"><is><t>備考</t></is></c>`;
        sheet1 += `\n    </row>`;

        // 3行目: 曜日ヘッダー行
        sheet1 += `\n    <row r="3" ht="20" customHeight="1">
      <c r="A3" s="2"/>
      <c r="B3" s="2"/>`;
        for (let d = 0; d < numDays; d++) {
            const di = term.dates[d];
            const colLetter = toColLetter(3 + d);
            let sIdx = 2; // 平日
            if (di.weekday === '土' || di.wIdx === 5) sIdx = 3;
            else if (di.weekday === '日' || di.wIdx === 6 || di.isHoliday) sIdx = 4;
            sheet1 += `\n      <c r="${colLetter}3" s="${sIdx}" t="inlineStr"><is><t>${di.weekday || di.w}</t></is></c>`;
        }
        sheet1 += `\n      <c r="${colOff}3" s="2"/>
      <c r="${colPaid}3" s="2"/>
      <c r="${colRemarks}3" s="2"/>
    </row>`;

        // 有効スタッフのみ抽出
        const validStaff = staffList.filter(s => !s.isUnused);
        const maxRow = 3 + validStaff.length;

        // データ行（row 4〜: 希望枠は完全空欄）
        validStaff.forEach((staff, idx) => {
            const r = idx + 4;
            sheet1 += `\n    <row r="${r}" ht="20" customHeight="1">
      <c r="A${r}" s="5"><v>${idx + 1}</v></c>
      <c r="B${r}" s="6" t="inlineStr"><is><t>${escapeXmlText(staff.name)}</t></is></c>`;

            for (let d = 0; d < numDays; d++) {
                const colLetter = toColLetter(3 + d);
                sheet1 += `\n      <c r="${colLetter}${r}" s="5"/>`;
            }

            const rng = `C${r}:${lastDayCol}${r}`;
            const fOff = `COUNTIF(${rng},&quot;休&quot;)+0.5*(COUNTIF(${rng},&quot;○/休&quot;)+COUNTIF(${rng},&quot;〇/休&quot;)+COUNTIF(${rng},&quot;休/○&quot;)+COUNTIF(${rng},&quot;休/〇&quot;))`;
            const fPaid = `COUNTIF(${rng},&quot;有&quot;)+0.5*(COUNTIF(${rng},&quot;○/有&quot;)+COUNTIF(${rng},&quot;〇/有&quot;)+COUNTIF(${rng},&quot;有/○&quot;)+COUNTIF(${rng},&quot;有/〇&quot;))`;
            // ★ スタッフ入力用の空白勤務表では、備考欄も完全に空欄で出力する（他タームの備考が残らないようにする）
            sheet1 += `\n      <c r="${colOff}${r}" s="7"><f>${fOff}</f><v>0</v></c>
      <c r="${colPaid}${r}" s="7"><f>${fPaid}</f><v>0</v></c>
      <c r="${colRemarks}${r}" s="6"/>
    </row>`;
        });

        sheet1 += `\n  </sheetData>`;

        // ドロップダウンリスト（プルダウンデータ入力規則）を C4:{lastDayCol}{maxRow} に適用
        sheet1 += `\n  <dataValidations count="1">
    <dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="C4:${lastDayCol}${maxRow}" promptTitle="希望勤務の選択" prompt="プルダウンから希望勤務記号を選択してください。" errorTitle="入力値エラー" error="一覧（プルダウン）にある記号のみ入力できます。">
      <formula1>&quot;休,有,○,出,早,遅,E,8時,ハヤ,オソ,イブ,○/休,休/○,○/有,有/○,上1,上2,上3,上4,上5,下1,下2,下3,ー&quot;</formula1>
    </dataValidation>
  </dataValidations>`;
        sheet1 += `\n  <pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>\n</worksheet>`;

        const files = [
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rels },
            { name: 'xl/workbook.xml', data: workbook },
            { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
            { name: 'xl/styles.xml', data: styles },
            { name: 'xl/worksheets/sheet1.xml', data: sheet1 }
        ];

        const zipBuf = createZipUint8Array(files);
        const blob = new Blob([zipBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `${title.split('（')[0].replace(/\s+/g, '')}.xlsx`);
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
            if (document.body.contains(link)) document.body.removeChild(link);
            URL.revokeObjectURL(url);
        }, 2000);
        showToast('📄 スタッフ配布用の空白勤務表（.xlsx）をダウンロードしました！');
    }

    // ★ ST専用スタッフ希望勤務入力シート (.xlsx) のダウンロード実行
    function downloadBlankXlsxForST() {
        const term = getTermInfo();

        const numDays = term.dates.length;
        const title = `${term.first.m}月${term.first.day}日～${term.last.m}月${term.last.day}日 スタッフ希望勤務入力シート（希望勤務はプルダウンから選択してください）`;

        const lastColLetter = toColLetter(1 + numDays); // 28日ならAC(列29), 29日ならAD(列30)

        const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

        const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

        const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="希望入力シート" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

        const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

        const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="11"/><name val="游ゴシック"/></font>
    <font><b/><sz val="11"/><name val="游ゴシック"/></font>
    <font><b/><sz val="12"/><name val="游ゴシック"/><color rgb="1E293B"/></font>
    <font><b/><sz val="11"/><name val="游ゴシック"/><color rgb="2563EB"/></font>
    <font><b/><sz val="11"/><name val="游ゴシック"/><color rgb="DC2626"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="EFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FEF2F2"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/></border>
    <border>
      <left style="thin"><color rgb="CBD5E1"/></left>
      <right style="thin"><color rgb="CBD5E1"/></right>
      <top style="thin"><color rgb="CBD5E1"/></top>
      <bottom style="thin"><color rgb="CBD5E1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

        // ★ 各階への振り分けと役職ソート（係長→主任→副主任→希望入力ページの記載順）
        const floors = [
            { key: '1F', label: '1階' },
            { key: '2F', label: '2階' },
            { key: '3F', label: '3階' },
            { key: '南', label: '南' }
        ];

        function getRoleRank(s) {
            if (s.isSectionChief) return 1;
            if (s.isChief) return 2;
            if (s.isSubChief) return 3;
            return 4;
        }

        const validStaff = staffList.filter(s => !s.isUnused);
        const floorStaffMap = {
            '1F': [],
            '2F': [],
            '3F': [],
            '南': []
        };

        validStaff.forEach(s => {
            let matchedKey = floors.find(f => f.key === s.floor || (s.floor && s.floor.includes(f.key)))?.key;
            if (!matchedKey) matchedKey = '1F';
            floorStaffMap[matchedKey].push(s);
        });

        floors.forEach(f => {
            floorStaffMap[f.key].sort((a, b) => {
                const rankA = getRoleRank(a);
                const rankB = getRoleRank(b);
                if (rankA !== rankB) return rankA - rankB;
                return a.id - b.id; // 希望入力ページの記載順（id順）
            });
        });

        let sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="16" customWidth="1"/>
    <col min="2" max="${1 + numDays}" width="6" customWidth="1"/>
  </cols>
  <sheetData>
    <row r="1" ht="24" customHeight="1">
      <c r="A1" s="1" t="inlineStr"><is><t>${title}</t></is></c>
    </row>`;

        let currentRow = 2;
        const validationRanges = [];

        floors.forEach((f, fIdx) => {
            const list = floorStaffMap[f.key];

            // 1. 日付ヘッダー行
            const rHeaderDate = currentRow++;
            sheet1 += `\n    <row r="${rHeaderDate}" ht="22" customHeight="1">
      <c r="A${rHeaderDate}" s="2" t="inlineStr"><is><t>氏名</t></is></c>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const colLetter = toColLetter(2 + d);
                sheet1 += `\n      <c r="${colLetter}${rHeaderDate}" s="2" t="inlineStr"><is><t>${di.m}/${di.day}</t></is></c>`;
            }
            sheet1 += `\n    </row>`;

            // 2. 曜日ヘッダー行
            const rHeaderDay = currentRow++;
            sheet1 += `\n    <row r="${rHeaderDay}" ht="20" customHeight="1">
      <c r="A${rHeaderDay}" s="2"/>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const colLetter = toColLetter(2 + d);
                let sIdx = 2;
                if (di.weekday === '土' || di.wIdx === 5) sIdx = 3;
                else if (di.weekday === '日' || di.wIdx === 6 || di.isHoliday) sIdx = 4;
                sheet1 += `\n      <c r="${colLetter}${rHeaderDay}" s="${sIdx}" t="inlineStr"><is><t>${di.weekday || di.w}</t></is></c>`;
            }
            sheet1 += `\n    </row>`;

            // 3. スタッフ行（トグルで選ばれた人数分に柔軟に対応）
            if (list.length > 0) {
                const startStaffRow = currentRow;
                list.forEach(staff => {
                    const rStaff = currentRow++;
                    sheet1 += `\n    <row r="${rStaff}" ht="20" customHeight="1">
      <c r="A${rStaff}" s="6" t="inlineStr"><is><t>${escapeXmlText(staff.name)}</t></is></c>`;
                    for (let d = 0; d < numDays; d++) {
                        const colLetter = toColLetter(2 + d);
                        sheet1 += `\n      <c r="${colLetter}${rStaff}" s="5"/>`;
                    }
                    sheet1 += `\n    </row>`;
                });
                const endStaffRow = currentRow - 1;
                validationRanges.push(`B${startStaffRow}:${lastColLetter}${endStaffRow}`);
            }

            // 4. 各フロア間の空行（1行）
            sheet1 += `\n    <row r="${currentRow}" ht="18"/>`;
            currentRow++;
        });

        sheet1 += `\n  </sheetData>`;

        // ドロップダウンリスト（プルダウンデータ入力規則）を全フロアの希望枠に適用
        if (validationRanges.length > 0) {
            sheet1 += `\n  <dataValidations count="1">
    <dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${validationRanges.join(' ')}" promptTitle="希望勤務の選択" prompt="プルダウンから希望勤務記号を選択してください。" errorTitle="入力値エラー" error="一覧（プルダウン）にある記号のみ入力できます。">
      <formula1>&quot;休,有,○,出,早,遅,E,8時,ハヤ,オソ,イブ,○/休,休/○,○/有,有/○,上1,上2,上3,上4,上5,下1,下2,下3,ー&quot;</formula1>
    </dataValidation>
  </dataValidations>`;
        }

        sheet1 += `\n  <pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>\n</worksheet>`;

        const files = [
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rels },
            { name: 'xl/workbook.xml', data: workbook },
            { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
            { name: 'xl/styles.xml', data: styles },
            { name: 'xl/worksheets/sheet1.xml', data: sheet1 }
        ];

        const zipBuf = createZipUint8Array(files);
        const blob = new Blob([zipBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        // ★ ユーザー指示: ST用空白シートファイル名は「ST4月1日～4月28日スタッフ希望勤務入力シート.xlsx」
        link.setAttribute('download', `ST${term.first.m}月${term.first.day}日～${term.last.m}月${term.last.day}日スタッフ希望勤務入力シート.xlsx`);
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
            if (document.body.contains(link)) document.body.removeChild(link);
            URL.revokeObjectURL(url);
        }, 2000);
        showToast('📄 ST用スタッフ希望勤務入力シート (.xlsx) をダウンロードしました！');
    }
    const ALLOWED_SYMBOLS = new Set([
        '○', '休', '有', '特', '出', '早', '遅', 'E', '8時',
        'ハヤ', 'オソ', 'イブ',
        '○/休', '休/○', '○/有', '有/○',
        '上1', '上2', '上3', '上4', '上5',
        '下1', '下2', '下3', '下4', '下5',
        'ー'
    ]);

    function normalizeSymbol(val) {
        if (!val) return null;
        let s = val.toString().trim();
        if (!s) return null;

        // 表記揺れの自動吸収
        if (s === '公休' || s === '公' || s === '休日') return '休';
        if (s === '有休' || s === '有給' || s === '年休') return '有';
        if (s === '特' || s === '特休' || s === '特別休暇') return '特';
        if (s === '〇' || s === '◯' || s === '◦' || s === '•' || s === '･' || s === '●' || s === '日勤' || s === '日' || s === 'O' || s === 'o' || s === '○') return '○';
        if (s === '出張') return '出';
        if (s === '早番') return '早';
        if (s === '遅番') return '遅';
        if (s === 'イブニング' || s === 'Ｅ' || s === 'e') return 'E';
        if (s === '8' || s === '８' || s === '8:00') return '8時';
        if (s === 'ハヤ' || s === 'はや') return 'ハヤ';
        if (s === 'オソ' || s === 'おそ') return 'オソ';
        if (s === 'イブ' || s === 'いぶ') return 'イブ';
        if (s === 'ー' || s === '―' || s === '─' || s === '-' || s === 'ｰ' || s === '対象外') return 'ー';

        // 半日勤務の揺れ
        s = s.replace(/[〇◯◦•･●]/g, '○').replace(/公休/g, '休').replace(/有休/g, '有');
        if (s === '○/休' || s === '休/○' || s === '○/有' || s === '有/○') return s;

        // リフレッシュ休暇（全角数字を半角に変換）
        s = s.replace(/[１-５]/g, m => String.fromCharCode(m.charCodeAt(0) - 0xFEE0));
        if (/^[上下][1-5]$/.test(s)) return s;

        if (ALLOWED_SYMBOLS.has(s)) return s;
        return null;
    }

    // ==========================================
    // 希望勤務データのグリッド反映処理（赤字・太字・変更不可ロック）
    // ==========================================
    function applyScheduleImport(extractedItems, mode = 'merge', remarksMap = null) {
        const term = getTermInfo();

        // mode: 'replace' の場合は既存の入力希望および当タームの備考を一度クリア
        if (mode === 'replace') {
            for (let s = 0; s < NUM_STAFF; s++) {
                staffList[s].remarks = '';
                for (let d = 0; d < NUM_DAYS; d++) {
                    staffList[s].days[d] = '';
                }
            }
            autoAssignedRefKeys.clear();
            autoAssignedStaffIds.clear();
            lastSolveResult = null;
            lastScheduler = null;
            clearOutputTables();
        }

        if (remarksMap && typeof remarksMap === 'object') {
            Object.keys(remarksMap).forEach(sIdxStr => {
                const sIdx = parseInt(sIdxStr, 10);
                if (staffList[sIdx]) {
                    staffList[sIdx].remarks = cleanTextValue(remarksMap[sIdxStr]);
                }
            });
        }

        let updatedCount = 0;
        const affectedStaff = new Set();

        extractedItems.forEach(item => {
            const { staffIdx, dayIdx, symbol } = item;
            if (staffIdx >= 0 && staffIdx < NUM_STAFF && dayIdx >= 0 && dayIdx < NUM_DAYS) {
                const norm = normalizeSymbol(symbol);
                if (norm) {
                    staffList[staffIdx].days[dayIdx] = norm;
                    updatedCount++;
                    affectedStaff.add(staffIdx);
                } else if (mode === 'replace' && (!symbol || symbol === '')) {
                    staffList[staffIdx].days[dayIdx] = '';
                }
            }
        });

        // テーブル再描画 ＆ 自動保存
        renderInputTable();
        const modeText = mode === 'replace' ? '（既存枠クリア済み）' : '';
        saveStaffMaster();
        saveCurrentTermToStorage();
        if (updatedCount === 0) {
            showToast(`📄 【${term.title}】事前希望枠を全クリア（白紙）にしました`);
        } else {
            showToast(`🎉 【${term.title}】${affectedStaff.size}名・計${updatedCount}件の希望勤務を取り込みました${modeText}`);
        }
    }

    // ★ XMLノードから <rPh>（日本語Excelが自動付与する「ふりがな」タグ）を完全除外してテキストのみを抽出するヘルパー
    function extractXmlTextWithoutPhonetic(node) {
        if (!node) return '';
        const clone = node.cloneNode(true);
        // <rPh>（ふりがな要素）を削除してから <t> を連結する（これで「委員会イインカイ」等の文字化けを100%防止）
        const rPhNodes = clone.getElementsByTagName('rPh');
        while (rPhNodes.length > 0) {
            if (rPhNodes[0].parentNode) {
                rPhNodes[0].parentNode.removeChild(rPhNodes[0]);
            } else {
                break;
            }
        }
        const tNodes = clone.getElementsByTagName('t');
        let str = '';
        if (tNodes.length > 0) {
            for (let j = 0; j < tNodes.length; j++) {
                str += tNodes[j].textContent;
            }
        } else {
            str = clone.textContent || '';
        }
        return cleanTextValue(str);
    }

    // ★ CSV / TSV ファイルの自動文字コード判定読み込み（UTF-8 / Shift-JIS 自動判別）
    async function readTextFileAutoEncoding(file) {
        const buf = await file.arrayBuffer();
        const uint8 = new Uint8Array(buf);
        try {
            // まず UTF-8 (fatal: true) でデコードを試みる
            const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
            return utf8Decoder.decode(uint8);
        } catch (e) {
            // 日本語版Excelが出力した Shift-JIS (CP932) CSV の場合は Shift-JIS でデコード
            try {
                const sjisDecoder = new TextDecoder('shift-jis');
                return sjisDecoder.decode(uint8);
            } catch (e2) {
                return new TextDecoder().decode(uint8);
            }
        }
    }

    // ==========================================
    // 純粋JSによる .xlsx 解凍＆パース処理（ふりがな除去・28/29日動的列対応）
    // ==========================================
    async function parseXlsxBuffer(arrayBuffer) {
        const bytes = new Uint8Array(arrayBuffer);
        const view = new DataView(bytes.buffer);
        const textDecoder = new TextDecoder('utf-8');
        const entries = {};

        // Central Directory から正確な圧縮サイズ・オフセットを取得（Excel上書き保存時の Data Descriptor にも対応）
        const cdEntries = [];
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
            if (view.getUint32(i, true) === 0x06054b50) {
                const totalEntries = view.getUint16(i + 10, true);
                let cdPos = view.getUint32(i + 16, true);
                for (let e = 0; e < totalEntries && cdPos < bytes.length - 46; e++) {
                    if (view.getUint32(cdPos, true) !== 0x02014b50) break;
                    const method = view.getUint16(cdPos + 10, true);
                    const compSize = view.getUint32(cdPos + 20, true);
                    const nameLen = view.getUint16(cdPos + 28, true);
                    const extraLen = view.getUint16(cdPos + 30, true);
                    const commentLen = view.getUint16(cdPos + 32, true);
                    const localOffset = view.getUint32(cdPos + 42, true);
                    const name = textDecoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
                    cdEntries.push({ name, method, compSize, localOffset });
                    cdPos += 46 + nameLen + extraLen + commentLen;
                }
                break;
            }
        }

        async function inflateEntry(method, compData) {
            if (method === 0) return compData;
            if (method === 8 && typeof DecompressionStream !== 'undefined') {
                try {
                    const ds = new DecompressionStream('deflate-raw');
                    const writer = ds.writable.getWriter();
                    writer.write(compData).catch(() => {});
                    writer.close().catch(() => {});
                    const reader = ds.readable.getReader();
                    const chunks = [];
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        chunks.push(value);
                    }
                    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
                    const decompData = new Uint8Array(totalLen);
                    let off = 0;
                    for (const c of chunks) {
                        decompData.set(c, off);
                        off += c.length;
                    }
                    return decompData;
                } catch (e) {
                    console.warn('Decompress error', e);
                }
            }
            return null;
        }

        if (cdEntries.length > 0) {
            for (const ce of cdEntries) {
                if (!ce.name.endsWith('.xml') && !ce.name.endsWith('.rels')) continue;
                const pos = ce.localOffset;
                if (pos + 30 <= bytes.length && view.getUint32(pos, true) === 0x04034b50) {
                    const nameLen = view.getUint16(pos + 26, true);
                    const extraLen = view.getUint16(pos + 28, true);
                    const dataStart = pos + 30 + nameLen + extraLen;
                    const compData = bytes.subarray(dataStart, dataStart + ce.compSize);
                    const decompData = await inflateEntry(ce.method, compData);
                    if (decompData) {
                        entries[ce.name] = textDecoder.decode(decompData);
                    }
                }
            }
        } else {
            let pos = 0;
            while (pos < bytes.length - 4) {
                const sig = view.getUint32(pos, true);
                if (sig === 0x04034b50) {
                    const method = view.getUint16(pos + 8, true);
                    const compSize = view.getUint32(pos + 18, true);
                    const nameLen = view.getUint16(pos + 26, true);
                    const extraLen = view.getUint16(pos + 28, true);
                    const name = textDecoder.decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
                    const dataStart = pos + 30 + nameLen + extraLen;
                    if (name.endsWith('.xml') || name.endsWith('.rels')) {
                        const compData = bytes.subarray(dataStart, dataStart + compSize);
                        const decompData = await inflateEntry(method, compData);
                        if (decompData) {
                            entries[name] = textDecoder.decode(decompData);
                        }
                    }
                    pos = dataStart + (compSize || 1);
                } else {
                    pos++;
                }
            }
        }

        // sharedStrings.xml の抽出（★ <rPh> ふりがなタグを完全除外！）
        const sharedStrings = [];
        const sharedKey = Object.keys(entries).find(k => k.toLowerCase() === 'xl/sharedstrings.xml');
        if (sharedKey && entries[sharedKey]) {
            const parser = new DOMParser();
            const xmlDoc = parser.parseFromString(entries[sharedKey], 'text/xml');
            const siNodes = xmlDoc.getElementsByTagName('si');
            for (let i = 0; i < siNodes.length; i++) {
                sharedStrings.push(extractXmlTextWithoutPhonetic(siNodes[i]));
            }
        }

        const sheetKey = Object.keys(entries).find(k => k.toLowerCase() === 'xl/worksheets/sheet1.xml')
            || Object.keys(entries).find(k => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
        const sheetXml = sheetKey ? entries[sheetKey] : null;
        if (!sheetXml) {
            throw new Error('Excelシート（sheet1.xml）が見つかりませんでした。');
        }

        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(sheetXml, 'text/xml');
        const cNodes = xmlDoc.getElementsByTagName('c');

        function getCellText(c) {
            const t = c.getAttribute('t');
            if (t === 's') {
                const vNode = c.getElementsByTagName('v')[0];
                if (vNode) return sharedStrings[parseInt(vNode.textContent, 10)] || '';
                return '';
            } else if (t === 'inlineStr') {
                const isNode = c.getElementsByTagName('is')[0];
                return extractXmlTextWithoutPhonetic(isNode || c);
            } else if (t === 'str') {
                const vNode = c.getElementsByTagName('v')[0];
                return cleanTextValue(vNode ? vNode.textContent : '');
            } else {
                const fNode = c.getElementsByTagName('f')[0];
                if (fNode) return ''; // 数式セル（集計列など）のキャッシュ数値 <v>0</v> は文字列として扱わない
                const vNode = c.getElementsByTagName('v')[0];
                return cleanTextValue(vNode ? vNode.textContent : '');
            }
        }

        // タイトルから期間開始日を検出
        let detectedStartDate = null;
        const titleRegex = /(?:(\d{4})[年\/-])?(\d{1,2})月(\d{1,2})日[～〜~-](\d{1,2})月(\d{1,2})日/;
        const currentYear = document.getElementById('termStartDate')?.value
            ? parseInt(document.getElementById('termStartDate').value.split('-')[0], 10)
            : 2026;

        // 全セルをマップ化
        const cellMap = new Map(); // "row,col" -> { c, text }
        let maxRow = 0;
        let maxCol = 0;

        for (let i = 0; i < cNodes.length; i++) {
            const c = cNodes[i];
            const ref = c.getAttribute('r');
            if (!ref) continue;
            const m = ref.match(/^([A-Z]+)([0-9]+)$/);
            if (!m) continue;
            const colStr = m[1];
            const row = parseInt(m[2], 10);
            let col = 0;
            for (let k = 0; k < colStr.length; k++) {
                col = col * 26 + (colStr.charCodeAt(k) - 64);
            }
            const text = getCellText(c);
            cellMap.set(`${row},${col}`, { c, text, ref });
            if (row > maxRow) maxRow = row;
            if (col > maxCol) maxCol = col;

            if (row === 1 && col === 1 && text) {
                const tm = text.match(titleRegex);
                if (tm) {
                    const y = tm[1] ? parseInt(tm[1], 10) : currentYear;
                    const mon = String(parseInt(tm[2], 10)).padStart(2, '0');
                    const day = String(parseInt(tm[3], 10)).padStart(2, '0');
                    const candidate = `${y}-${mon}-${day}`;
                    const matchedTerm = findTermByStartDate(candidate);
                    detectedStartDate = matchedTerm ? matchedTerm.startDate : candidate;
                }
            }
        }

        // ★ ver.41.0: シート上部（1〜20行目）を走査して現行フォーマット（最上段全体集計＋セクション独立表: A列=氏名/項目, B列〜=日付）および旧シート・希望入力シートを自動判別！
        let dayStartCol = 3; // デフォルト: C列 (希望入力シート)
        let remarksCol = -1;
        let nameCol = 2;     // デフォルト: B列 (希望入力シート)
        let dataStartRow = 4;

        const a2Text = cleanTextValue(cellMap.get('2,1')?.text || '');
        const b2Text = cleanTextValue(cellMap.get('2,2')?.text || '');
        const c2Text = cleanTextValue(cellMap.get('2,3')?.text || '');
        const isDateLike = (txt) => /^\d{1,2}\/\d{1,2}$/.test(cleanTextValue(txt || ''));

        let detectedNewExportFormat = false;
        if (a2Text === '氏名' || ((a2Text === '項目' || a2Text === '' || a2Text.includes('集計')) && isDateLike(b2Text))) {
            detectedNewExportFormat = true;
        } else {
            for (let r = 1; r <= Math.min(20, maxRow); r++) {
                const c1 = cleanTextValue(cellMap.get(`${r},1`)?.text || '');
                const c2 = cleanTextValue(cellMap.get(`${r},2`)?.text || '');
                if ((c1 === '氏名' || c1 === '項目') && isDateLike(c2)) {
                    detectedNewExportFormat = true;
                    break;
                }
            }
        }

        if (detectedNewExportFormat) {
            // 完成・修正勤務表 (exportExcelSpreadsheet): A列=氏名, B列〜=日付（最上段全体集計＋セクション独立表）
            nameCol = 1;
            dayStartCol = 2;
            dataStartRow = 3;
        } else if (a2Text === 'No' && b2Text === '氏名' && c2Text === '8時可') {
            // 旧レイアウト: A=No, B=氏名, L(12)〜=日付
            nameCol = 2;
            dayStartCol = 12;
            dataStartRow = 3;
        } else {
            // 希望入力シート (downloadBlankXlsx): A=No, B=氏名, C(3)〜=日付
            nameCol = 2;
            dayStartCol = 3;
            dataStartRow = 4;
        }

        // 上部ヘッダー行から「備考」または「備考（メモ）」列を探す
        for (let r = 2; r <= Math.min(20, maxRow) && remarksCol === -1; r++) {
            for (let col = 1; col <= maxCol; col++) {
                const hText = cellMap.get(`${r},${col}`)?.text || '';
                if (hText.includes('備考') || hText.includes('メモ') || hText.includes('コメント')) {
                    remarksCol = col;
                    break;
                }
            }
        }

        // 対象タームの日数（28日 or 29日）を判定
        const targetTerm = findTermByStartDate(detectedStartDate || currentWorkingStartDate);
        const sheetNumDays = targetTerm ? targetTerm.numDays : NUM_DAYS;

        if (remarksCol === -1 && dataStartRow === 4) {
            remarksCol = (dayStartCol === 3) ? (5 + sheetNumDays) : (10 + sheetNumDays);
        }

        // 有効スタッフのインデックス一覧
        const validStaffIndices = [];
        staffList.forEach((st, idx) => {
            if (!st.isUnused) validStaffIndices.push(idx);
        });

        const items = [];
        const remarksMap = {};
        // ★ ver.42.1: 病棟Excel末尾の「○階ST」「○階応援ハーフマン」連携セクションを読み飛ばすガード（同姓同名によるPO上書き防止）
        let inLinkedTailSection = false;

        for (let row = dataStartRow; row <= maxRow; row++) {
            const rawName = cellMap.get(`${row},${nameCol}`)?.text || '';
            const rowName = cleanTextValue(rawName);

            if (!isST && !isLife && rowName) {
                if (/^(1階|2階|3階|南)(ST|応援ハーフマン)/.test(rowName) || rowName.includes('応援ハーフマン')) {
                    inLinkedTailSection = true;
                    continue;
                }
            }
            if (inLinkedTailSection) {
                continue;
            }

            // ★ ver.41.0 / ver.42.1: 全体集計行（最上段）・セクション見出し行・セクション集計行は break せず continue でスキップし、シート末尾まで全セクションのスタッフ行を読み込む！
            if (
                ['出勤人数合計', '実数合計', '出勤合計', '訪問出勤', '訪問実数', '通所出勤', '通所実数', 'PT A', 'OT A', 'PT B', 'OT B', 'PT 2', 'OT 2', 'PT 3', 'OT 3', 'ST 出勤', 'ST 実数', 'ﾊｰﾌﾏﾝ', '早番', '遅番', '早', '遅', 'E', '8時', '専従', '1階', '2階', '3階', '南', '合計', '管理', '訪問', '通所', 'クラーク', '全体集計', '全体総数', 'PT総数', 'OT総数', 'ST総数', '役職者', 'スケジューラー'].some(k => rowName === k || rowName.startsWith(k + ' ') || rowName.startsWith(k + '実数') || rowName.startsWith(k + '出勤') || rowName.startsWith(k + '集計') || rowName.startsWith(k + 'PT') || rowName.startsWith(k + 'OT') || rowName.startsWith(k + 'ST') || rowName.endsWith('合計') || rowName.endsWith('総数'))
            ) {
                continue;
            }

            // スタッフの特定（実在スタッフ名の一致を最優先）
            let staffIdx = -1;
            if (rowName && !['氏名', 'No', '役職', '所属', 'フロア'].includes(rowName)) {
                const byName = staffList.findIndex(st => !st.isUnused && cleanTextValue(st.name) === rowName);
                if (byName >= 0) staffIdx = byName;
            }

            // もしnameColで見つからない場合、A列またはB列でスタッフ名を探す
            if (staffIdx === -1) {
                const altCol = (nameCol === 1 ? 2 : 1);
                const altName = cleanTextValue(cellMap.get(`${row},${altCol}`)?.text || '');
                if (altName && !['氏名', 'No', '役職', '所属', 'フロア'].includes(altName)) {
                    const byAltName = staffList.findIndex(st => !st.isUnused && cleanTextValue(st.name) === altName);
                    if (byAltName >= 0) staffIdx = byAltName;
                }
            }

            // A列が明確な純粋数字スタッフ番号(1〜NUM_STAFF)である場合のフォールバック
            // ★ ver.42.1: parseInt("3階PT(Aチーム)")===3 による誤上書きを物理遮断するため /^\d+$/ で厳密検証
            if (staffIdx === -1) {
                const noText = cleanTextValue(cellMap.get(`${row},1`)?.text || '');
                if (/^\d+$/.test(noText)) {
                    const noVal = parseInt(noText, 10);
                    if (noVal >= 1 && noVal <= NUM_STAFF) {
                        staffIdx = noVal - 1;
                    }
                }
            }

            // 実在スタッフと特定できなかった行（曜日ヘッダー行・フロア区切り空行など）は100%安全にスキップ！
            if (staffIdx < 0 || staffIdx >= NUM_STAFF || staffList[staffIdx].isUnused) continue;

            // 日付セルの読み取り
            for (let d = 0; d < sheetNumDays; d++) {
                const col = dayStartCol + d;
                const cellEntry = cellMap.get(`${row},${col}`);
                if (cellEntry && cellEntry.text) {
                    items.push({
                        staffIdx,
                        dayIdx: d,
                        symbol: cellEntry.text
                    });
                }
            }

            // 右側の備考（コメント）列の読み取り
            if (remarksCol > 0) {
                const remEntry = cellMap.get(`${row},${remarksCol}`);
                if (remEntry && remEntry.text && remEntry.text !== '-') {
                    remarksMap[staffIdx] = remEntry.text;
                } else {
                    remarksMap[staffIdx] = '';
                }
            }
        }

        return { items, startDate: detectedStartDate, remarksMap };
    }

    // ==========================================
    // CSV / TSV テキストのパース処理
    // ==========================================
    function parseCsvOrTsvText(text) {
        const cleanFullText = text.replace(/^\uFEFF/, '');
        const lines = cleanFullText.split(/\r?\n/).filter(l => l.trim().length > 0);
        if (lines.length === 0) return { items: [], startDate: null, remarksMap: {} };

        const isTsv = lines[0].includes('\t');
        function parseLine(line) {
            if (isTsv) return line.split('\t').map(c => cleanTextValue(c.replace(/^"(.*)"$/, '$1')));
            const res = [];
            let cur = '';
            let inQ = false;
            for (let i = 0; i < line.length; i++) {
                const ch = line[i];
                if (ch === '"') {
                    if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
                    else { inQ = !inQ; }
                } else if (ch === ',' && !inQ) {
                    res.push(cleanTextValue(cur));
                    cur = '';
                } else {
                    cur += ch;
                }
            }
            res.push(cleanTextValue(cur));
            return res;
        }

        const rows = lines.map(parseLine);
        const items = [];
        const remarksMap = {};

        let detectedStartDate = null;
        const currentYear = document.getElementById('termStartDate')?.value ? parseInt(document.getElementById('termStartDate').value.split('-')[0], 10) : 2026;

        for (let i = 0; i < Math.min(3, rows.length); i++) {
            const lineStr = rows[i].join(' ');
            const m = lineStr.match(/(?:(\d{4})[年\/-])?(\d{1,2})[月\/-](\d{1,2})/);
            if (m) {
                const y = m[1] ? parseInt(m[1], 10) : currentYear;
                const mon = String(parseInt(m[2], 10)).padStart(2, '0');
                const day = String(parseInt(m[3], 10)).padStart(2, '0');
                const candidate = `${y}-${mon}-${day}`;
                const matchedTerm = findTermByStartDate(candidate);
                detectedStartDate = matchedTerm ? matchedTerm.startDate : candidate;
                break;
            }
        }

        if ((rows[0].length === 28 || rows[0].length === 29) && rows.length <= NUM_STAFF) {
            rows.forEach((rowVals, sIdx) => {
                rowVals.forEach((val, dIdx) => {
                    if (val) items.push({ staffIdx: sIdx, dayIdx: dIdx, symbol: val });
                });
            });
            return { items, startDate: detectedStartDate, remarksMap };
        }

        let headerRowIdx = -1;
        let dayColStart = 2;
        let remarksColIdx = -1;

        for (let i = 0; i < Math.min(5, rows.length); i++) {
            const r = rows[i];
            if (r.some(cell => cell.includes('No') || cell.includes('氏名') || cell.includes('/'))) {
                headerRowIdx = i;
                for (let c = 0; c < r.length; c++) {
                    if (/\d+[\/月]\d+/.test(r[c])) {
                        dayColStart = c;
                        break;
                    }
                }
                for (let c = 0; c < r.length; c++) {
                    if (r[c].includes('備考') || r[c].includes('メモ')) {
                        remarksColIdx = c;
                        break;
                    }
                }
                break;
            }
        }

        const dataStartRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
        for (let r = dataStartRow; r < rows.length; r++) {
            const rowVals = rows[r];
            if (rowVals.length < 2) continue;

            let staffIdx = -1;
            const noVal = parseInt(rowVals[0], 10);
            if (!isNaN(noVal) && noVal >= 1 && noVal <= NUM_STAFF) {
                staffIdx = noVal - 1;
            } else {
                const nameVal = rowVals[1] || rowVals[0];
                if (nameVal) {
                    const found = staffList.findIndex(st => cleanTextValue(st.name) === nameVal);
                    if (found >= 0) staffIdx = found;
                }
            }

            if (staffIdx >= 0 && staffIdx < NUM_STAFF) {
                for (let d = 0; d < NUM_DAYS; d++) {
                    const col = dayColStart + d;
                    if (col < rowVals.length && rowVals[col]) {
                        items.push({ staffIdx, dayIdx: d, symbol: rowVals[col] });
                    }
                }
                if (remarksColIdx >= 0 && remarksColIdx < rowVals.length) {
                    remarksMap[staffIdx] = rowVals[remarksColIdx] || '';
                }
            }
        }

        return { items, startDate: detectedStartDate, remarksMap };
    }

    // ==========================================
    // ファイル取り込みイベント（.xlsx / .csv / .tsv）
    // ==========================================
    const importScheduleFileInput = document.getElementById('importScheduleFileInput');
    if (importScheduleFileInput) {
        importScheduleFileInput.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;

            try {
                let parseResult;
                if (file.name.toLowerCase().endsWith('.xlsx')) {
                    const buf = await file.arrayBuffer();
                    parseResult = await parseXlsxBuffer(buf);
                } else {
                    const text = await readTextFileAutoEncoding(file);
                    parseResult = parseCsvOrTsvText(text);
                }

                pushHistory();

                if (parseResult && parseResult.startDate) {
                    const startDateInput = document.getElementById('termStartDate');
                    if (startDateInput) {
                        startDateInput.value = parseResult.startDate;
                        currentWorkingStartDate = parseResult.startDate;
                        getTermInfo();
                    }
                }

                if (!parseResult || !parseResult.items || parseResult.items.length === 0) {
                    applyScheduleImport([], 'replace', parseResult ? parseResult.remarksMap : null);
                    showToast('📄 白紙の希望シートを取り込みました。事前希望枠を全クリア（白紙）にしました。');
                    return;
                }

                applyScheduleImport(parseResult.items, 'replace', parseResult.remarksMap);
                checkInputConstraints(false);

            } catch (err) {
                console.error(err);
                alert('ファイルの取り込みに失敗しました: ' + err.message);
            } finally {
                importScheduleFileInput.value = '';
            }
        });
    }

    // ==========================================
    // 修正済み確定勤務表ファイル取り込み共通処理
    // ==========================================
    async function handleImportSchedule(file, isFinalStage) {
        if (!file) return;

        try {
            let parseResult;
            if (file.name.toLowerCase().endsWith('.xlsx')) {
                const buf = await file.arrayBuffer();
                parseResult = await parseXlsxBuffer(buf);
            } else {
                const text = await readTextFileAutoEncoding(file);
                parseResult = parseCsvOrTsvText(text);
            }

            if (!parseResult || !parseResult.items || parseResult.items.length === 0) {
                alert('ファイルから有効な勤務データが読み取れませんでした。形式をご確認ください。');
                return;
            }

            pushHistory();

            if (parseResult.startDate) {
                const startDateInput = document.getElementById('termStartDate');
                if (startDateInput) {
                    startDateInput.value = parseResult.startDate;
                    currentWorkingStartDate = parseResult.startDate;
                    getTermInfo();
                }
            }

            if (parseResult.remarksMap && typeof parseResult.remarksMap === 'object') {
                Object.keys(parseResult.remarksMap).forEach(sIdxStr => {
                    const sIdx = parseInt(sIdxStr, 10);
                    if (staffList[sIdx] && parseResult.remarksMap[sIdxStr] !== undefined) {
                        staffList[sIdx].remarks = cleanTextValue(parseResult.remarksMap[sIdxStr]);
                    }
                });
            }

            const term = getTermInfo();

            const stdHolidayVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');

            if (!lastScheduler) {
                lastScheduler = new ShiftScheduler(staffList, {
                    standardHolidays: stdHolidayVal,
                    dates: term.dates,
                    dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                    isST: isST,
                    isSouth: isSouth,
                    isLife: isLife,
                    lifeDailyWork: getLinkedLifeDailyWork(),
                    stDailyWork: getLinkedSTDailyWork(),
                    stDailyHeadCount: getLinkedSTDailyHeadCount(),
                    stDailyFtWork: getLinkedSTDailyFtWork(),
                    stDailyEarly: getLinkedSTDailyEarly(),
                    stDailyLate: getLinkedSTDailyLate(),
                    stDailyEve: getLinkedSTDailyEve(),
                    stFloorFtCount: getLinkedSTFloorFtCount()
                });
            }

            const newGrid = [];
            for (let s = 0; s < NUM_STAFF; s++) {
                const row = [];
                for (let d = 0; d < NUM_DAYS; d++) {
                    const originalWish = staffList[s].days[d] || '';
                    row.push({
                        symbol: originalWish ? originalWish : '',
                        isFixed: (originalWish !== '')
                    });
                }
                newGrid.push(row);
            }

            parseResult.items.forEach(item => {
                const { staffIdx, dayIdx, symbol } = item;
                if (staffIdx >= 0 && staffIdx < NUM_STAFF && dayIdx >= 0 && dayIdx < NUM_DAYS) {
                    const norm = normalizeSymbol(symbol);
                    if (norm) {
                        newGrid[staffIdx][dayIdx].symbol = norm;
                    }
                }
            });

            lastScheduler.grid = newGrid;
            const newStats = lastScheduler.calculateStats();
            lastSolveResult = {
                success: true,
                grid: newGrid,
                stats: newStats,
                errors: []
            };

            renderInputTable();
            renderOutputTable(newGrid, newStats);
            renderStatsDashboard(newStats);

            if (isFinalStage) {
                switchTab('checkTab');
                const checkRes = checkFinalConstraints(true);
                if (checkRes && !checkRes.isValid) {
                    showToast(`📂 修正済み勤務表を取り込みました（${checkRes.errors.length}件の制約指摘をブルー網掛けで表示中）`);
                } else {
                    showToast(`📂 修正済み勤務表を取り込みました（全制約が完全遵守されています！）`);
                }
            } else {
                switchTab('outputTab');
                const checkRes = checkWorkAreaConstraints(true);
                if (checkRes && !checkRes.isValid) {
                    showToast(`📂 修正済み勤務表を取り込みました（${checkRes.errors.length}件の制約指摘をブルー網掛けで表示中）`);
                } else {
                    showToast(`📂 修正済み勤務表を取り込みました（基本制約が完全遵守されています！）`);
                }
            }

            saveStaffMaster();
            saveCurrentTermToStorage();

        } catch (err) {
            console.error(err);
            alert('修正済み勤務表の取り込みに失敗しました: ' + err.message);
        }
    }

    // 修正作業エリア（ステージ2）のファイル取り込み
    const importModifiedWorkAreaFileInput = document.getElementById('importModifiedWorkAreaFileInput');
    if (importModifiedWorkAreaFileInput) {
        importModifiedWorkAreaFileInput.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            await handleImportSchedule(file, false);
            importModifiedWorkAreaFileInput.value = '';
        });
    }

    // 最終チェック&完成（ステージ3）のファイル取り込み
    const importModifiedScheduleFileInput = document.getElementById('importModifiedScheduleFileInput');
    if (importModifiedScheduleFileInput) {
        importModifiedScheduleFileInput.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            await handleImportSchedule(file, true);
            importModifiedScheduleFileInput.value = '';
        });
    }

    // 修正作業エリア（ステージ2）のチェックボタン
    const validateWorkAreaBtn = document.getElementById('validateWorkAreaBtn');
    if (validateWorkAreaBtn) {
        validateWorkAreaBtn.addEventListener('click', () => {
            checkWorkAreaConstraints(true, true);
        });
    }

    // 最終チェック&完成（ステージ3）のチェックボタン
    const validateOutputBtn = document.getElementById('validateOutputBtn');
    if (validateOutputBtn) {
        validateOutputBtn.addEventListener('click', () => {
            checkFinalConstraints(true, true);
        });
    }

    // 希望入力（ステージ1）のチェックボタン
    const validateInputBtn = document.getElementById('validateInputBtn');
    if (validateInputBtn) {
        validateInputBtn.addEventListener('click', () => {
            checkInputConstraints(true);
        });
    }


    // 4. スプレッドシート（.xls）エクスポート（A3横向き・全集計行・ST自動追従数式対応）
    const exportExcelBtn = document.getElementById('exportExcelBtn');
    if (exportExcelBtn) {
        exportExcelBtn.addEventListener('click', () => {
            safeExportExcel();
        });
    }

    const checkExportExcelBtn = document.getElementById('checkExportExcelBtn');
    if (checkExportExcelBtn) {
        checkExportExcelBtn.addEventListener('click', () => {
            safeExportExcel();
        });
    }

    function safeExportExcel() {
        try {
            let gridToExport = null;
            let statsToExport = null;

            if (lastSolveResult && lastSolveResult.grid) {
                gridToExport = lastSolveResult.grid;
                statsToExport = lastSolveResult.stats;
            } else if (lastScheduler && lastScheduler.grid) {
                gridToExport = lastScheduler.grid;
                statsToExport = lastScheduler.calculateStats();
            } else {
                const term = getTermInfo();

                const stdVal = parseFloat(document.getElementById('standardHolidaySelect')?.value || '8.0');
                const scheduler = new ShiftScheduler(staffList, {
                    standardHolidays: stdVal,
                    dates: term.dates,
                    dayOffsets: [...dayOffsets],
                dayOffsetReasons: [...dayOffsetReasons],
                lifeVisitOffsets: [...lifeVisitOffsets],
                lifeVisitOffsetReasons: [...lifeVisitOffsetReasons],
                lifeDaycareOffsets: [...lifeDaycareOffsets],
                lifeDaycareOffsetReasons: [...lifeDaycareOffsetReasons],
                    isST: isST,
                    isSouth: isSouth,
                    isLife: isLife,
                    lifeDailyWork: getLinkedLifeDailyWork(),
                    stDailyWork: getLinkedSTDailyWork(),
                    stDailyHeadCount: getLinkedSTDailyHeadCount(),
                    stDailyFtWork: getLinkedSTDailyFtWork(),
                    stDailyEarly: getLinkedSTDailyEarly(),
                    stDailyLate: getLinkedSTDailyLate(),
                    stDailyEve: getLinkedSTDailyEve(),
                    stFloorFtCount: getLinkedSTFloorFtCount()
                });
                gridToExport = scheduler.grid;
                statsToExport = scheduler.calculateStats();
            }

            exportExcelSpreadsheet(gridToExport, statsToExport);
        } catch (err) {
            console.error('Excelエクスポートエラー:', err);
            showToast('⚠️ Excel出力中にエラーが発生しました: ' + err.message);
        }
    }

    function exportExcelSpreadsheet(grid, stats) {
        const term = getTermInfo();

        const numDays = term.dates.length;
        const safeTitle = `${term.first.m}月${term.first.day}日～${term.last.m}月${term.last.day}日 勤務表`;
        // シート名禁則文字 (: \ / ? * [ ]) を全角またはハイフンにサニタイズ
        const sanitizedSheetName = `${term.first.m}月${term.first.day}日～${term.last.m}月${term.last.day}日勤務表`
            .replace(/[/\\?*\[\]:]/g, '_')
            .substring(0, 31);
        const title = safeTitle;

        // 動的列レターの算出
        const firstDayCol = 'B'; // 列2
        const lastDayCol = toColLetter(1 + numDays); // 28日: AC(列29), 29日: AD(列30)
        const colWork = toColLetter(2 + numDays);    // 28日: AD, 29日: AE
        const colOff = toColLetter(3 + numDays);     // 28日: AE, 29日: AF
        const colPaid = toColLetter(4 + numDays);    // 28日: AF, 29日: AG
        const colRef = toColLetter(5 + numDays);     // 28日: AG, 29日: AH
        const colEarly = toColLetter(6 + numDays);   // 28日: AH, 29日: AI
        const colLate = toColLetter(7 + numDays);    // 28日: AI, 29日: AJ
        const colEve = toColLetter(8 + numDays);     // 28日: AJ, 29日: AK
        const colH8 = toColLetter(9 + numDays);      // 28日: AK, 29日: AL
        const colRemarks = toColLetter(10 + numDays); // 28日: AL, 29日: AM

        const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

        const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

        const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${sanitizedSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

        const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

        const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="15">
    <font><sz val="9"/><name val="Meiryo"/><color rgb="000000"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="000000"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="DC2626"/></font>
    <font><b/><sz val="12"/><name val="Meiryo"/><color rgb="1E293B"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="EA580C"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="1D4ED8"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="EC4899"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="15803D"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="7C3AED"/></font>
    <font><sz val="9"/><name val="Meiryo"/><color rgb="64748B"/></font>
    <font><sz val="8"/><name val="Meiryo"/><color rgb="0F172A"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="854D0E"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="164E63"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="831843"/></font>
    <font><b/><sz val="9"/><name val="Meiryo"/><color rgb="065F46"/></font>
  </fonts>
  <fills count="12">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="EFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FEF2F2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F0FDF4"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="F3F4F6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FEF08A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="A5F3FC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FBCFE8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="BBF7D0"/></patternFill></fill>
  </fills>
  <borders count="9">
    <border><left/><right/><top/><bottom/></border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="thin"><color rgb="64748B"/></right>
      <top style="thin"><color rgb="64748B"/></top>
      <bottom style="thin"><color rgb="64748B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="medium"><color rgb="334155"/></right>
      <top style="thin"><color rgb="64748B"/></top>
      <bottom style="thin"><color rgb="64748B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="thin"><color rgb="64748B"/></right>
      <top style="thin"><color rgb="64748B"/></top>
      <bottom style="medium"><color rgb="1E293B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="medium"><color rgb="334155"/></right>
      <top style="thin"><color rgb="64748B"/></top>
      <bottom style="medium"><color rgb="1E293B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="thin"><color rgb="64748B"/></right>
      <top style="double"><color rgb="1E293B"/></top>
      <bottom style="medium"><color rgb="1E293B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="medium"><color rgb="334155"/></right>
      <top style="double"><color rgb="1E293B"/></top>
      <bottom style="medium"><color rgb="1E293B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="thin"><color rgb="64748B"/></right>
      <top style="medium"><color rgb="1E293B"/></top>
      <bottom style="thin"><color rgb="64748B"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="64748B"/></left>
      <right style="medium"><color rgb="334155"/></right>
      <top style="medium"><color rgb="1E293B"/></top>
      <bottom style="thin"><color rgb="64748B"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="47">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="9" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="2" borderId="7" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="10" fillId="2" borderId="8" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="8" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="2" xfId="0" applyFill="1" applyBorder="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="1" xfId="0" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="2" xfId="0" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="6" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="11" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="11" fillId="8" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="12" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="12" fillId="9" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="13" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="13" fillId="10" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="14" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="14" fillId="11" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="8" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="9" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="10" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="10" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="11" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="11" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

        // 有効スタッフのみ抽出
        const validStaffIndices = [];
        staffList.forEach((s, idx) => {
            if (!s.isUnused) validStaffIndices.push(idx);
        });

        // ワークカウント数式ヘルパー (○, 〇, 出, 早, 遅, E, 8時, ハヤ, オソ, イブ + 半休0.5)
        function makeWorkCountFormulaXml(rRng) {
            return `COUNTIF(${rRng},&quot;○&quot;)+COUNTIF(${rRng},&quot;〇&quot;)+COUNTIF(${rRng},&quot;出&quot;)+COUNTIF(${rRng},&quot;早&quot;)+COUNTIF(${rRng},&quot;遅&quot;)+COUNTIF(${rRng},&quot;E&quot;)+COUNTIF(${rRng},&quot;8時&quot;)+COUNTIF(${rRng},&quot;ハヤ&quot;)+COUNTIF(${rRng},&quot;オソ&quot;)+COUNTIF(${rRng},&quot;イブ&quot;)+0.5*(COUNTIF(${rRng},&quot;○/休&quot;)+COUNTIF(${rRng},&quot;〇/休&quot;)+COUNTIF(${rRng},&quot;休/○&quot;)+COUNTIF(${rRng},&quot;休/〇&quot;)+COUNTIF(${rRng},&quot;○/有&quot;)+COUNTIF(${rRng},&quot;〇/有&quot;)+COUNTIF(${rRng},&quot;有/○&quot;)+COUNTIF(${rRng},&quot;有/〇&quot;))`;
        }

        // リフレッシュ休暇数式ヘルパー
        function makeRefHolidayFormulaXml(rRng) {
            return `COUNTIF(${rRng},&quot;上1&quot;)+COUNTIF(${rRng},&quot;上2&quot;)+COUNTIF(${rRng},&quot;上3&quot;)+COUNTIF(${rRng},&quot;上4&quot;)+COUNTIF(${rRng},&quot;上5&quot;)+COUNTIF(${rRng},&quot;下1&quot;)+COUNTIF(${rRng},&quot;下2&quot;)+COUNTIF(${rRng},&quot;下3&quot;)`;
        }

        let sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="3" xSplit="1" topLeftCell="B4" activePane="bottomRight" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="18" customHeight="1"/>
  <cols>
    <col min="1" max="1" width="16" customWidth="1"/>`;

        // 日付列: 幅6.5（12/12 のような4桁日付が切れずにゆったり収まる幅）
        for (let d = 0; d < numDays; d++) {
            sheet1 += `\n    <col min="${2 + d}" max="${2 + d}" width="6.5" customWidth="1"/>`;
        }
        // 集計列: 幅5.5
        for (let c = 2 + numDays; c <= 9 + numDays; c++) {
            sheet1 += `\n    <col min="${c}" max="${c}" width="5.5" customWidth="1"/>`;
        }
        // 備考欄 (メモ): 幅162 (約1300ピクセル相当)
        sheet1 += `\n    <col min="${10 + numDays}" max="${10 + numDays}" width="162" customWidth="1"/>`;
        sheet1 += `\n  </cols>
  <sheetData>`;

        // ★ ver.38.0: 添付4準拠フォーマット（1人1行・上部全体集計・係長1人分離・セクション別独立表＆表ごとの日付/曜日ヘッダー）
        let curRow = 1;
        const nextRow = () => curRow++;

        const isRightThickDay = (d) => {
            const di = term.dates[d];
            return (d === numDays - 1) || (di && di.wIdx === 5); // 土曜日の右（週区切り）および最終日の右
        };

        const appendDateHeaderRows = (sectionLabel) => {
            const rDate = nextRow();
            sheet1 += `\n    <row r="${rDate}" ht="21" customHeight="1">
      <c r="A${rDate}" s="17" t="inlineStr"><is><t>氏名</t></is></c>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const col = toColLetter(2 + d);
                const sDate = isRightThickDay(d) ? 16 : 15; // ★ 8pt 非太字・上太線（週区切りは右太線）
                sheet1 += `\n      <c r="${col}${rDate}" s="${sDate}" t="inlineStr"><is><t>${di.label || di.day}</t></is></c>`;
            }
            sheet1 += `\n      <c r="${colWork}${rDate}" s="2" t="inlineStr"><is><t>出勤</t></is></c>
      <c r="${colOff}${rDate}" s="2" t="inlineStr"><is><t>公休</t></is></c>
      <c r="${colPaid}${rDate}" s="2" t="inlineStr"><is><t>有休</t></is></c>
      <c r="${colRef}${rDate}" s="2" t="inlineStr"><is><t>リフ</t></is></c>
      <c r="${colEarly}${rDate}" s="2" t="inlineStr"><is><t>早</t></is></c>
      <c r="${colLate}${rDate}" s="2" t="inlineStr"><is><t>遅</t></is></c>
      <c r="${colEve}${rDate}" s="2" t="inlineStr"><is><t>E</t></is></c>
      <c r="${colH8}${rDate}" s="2" t="inlineStr"><is><t>8時</t></is></c>
      <c r="${colRemarks}${rDate}" s="2" t="inlineStr"><is><t>備考（メモ）</t></is></c>
    </row>`;

            const rWd = nextRow();
            sheet1 += `\n    <row r="${rWd}" ht="19" customHeight="1">
      <c r="A${rWd}" s="19" t="inlineStr"><is><t>${escapeXmlText(sectionLabel || '')}</t></is></c>`;
            for (let d = 0; d < numDays; d++) {
                const di = term.dates[d];
                const col = toColLetter(2 + d);
                const rThick = isRightThickDay(d);
                let sIdx = rThick ? 19 : 18;
                if (di.wIdx === 5) sIdx = 3; // 土曜（下太線＋右太線）
                else if (di.wIdx === 6 || di.isHoliday) sIdx = rThick ? 20 : 4;
                sheet1 += `\n      <c r="${col}${rWd}" s="${sIdx}" t="inlineStr"><is><t>${di.weekday || di.w}</t></is></c>`;
            }
            sheet1 += `\n      <c r="${colWork}${rWd}" s="18"/><c r="${colOff}${rWd}" s="18"/><c r="${colPaid}${rWd}" s="18"/><c r="${colRef}${rWd}" s="18"/><c r="${colEarly}${rWd}" s="18"/><c r="${colLate}${rWd}" s="18"/><c r="${colEve}${rWd}" s="18"/><c r="${colH8}${rWd}" s="18"/><c r="${colRemarks}${rWd}" s="18"/>
    </row>`;
        };

        const appendStaffRow = (staffObj, rowCells, rowIdxInTable = 0) => {
            const r = nextRow();
            const rng = `${firstDayCol}${r}:${lastDayCol}${r}`;
            const isZebra = (rowIdxInTable % 2 === 1);
            sheet1 += `\n    <row r="${r}" ht="21" customHeight="1">
      <c r="A${r}" s="${isZebra ? 23 : 5}" t="inlineStr"><is><t>${escapeXmlText(staffObj.name || '')}</t></is></c>`;
            for (let d = 0; d < numDays; d++) {
                const col = toColLetter(2 + d);
                const cell = (rowCells && rowCells[d]) ? rowCells[d] : { symbol: '', isFixed: false };
                const rawSym = (typeof cell === 'object') ? (cell.symbol || '') : String(cell || '');
                const sym = rawSym.replace(/[◦•･◯○●]/g, '〇');
                const isFix = (typeof cell === 'object') ? !!cell.isFixed : false;
                const rThick = isRightThickDay(d);
                let sIdx;
                // ★ ユーザー指示 (ver.42.0): Excel出力でも 早(黄)・遅(水色)・E(ピンク)・8時(ミントグリーン) の4色を残す
                if (sym === '早' || sym === 'ハヤ') {
                    sIdx = isFix ? (rThick ? 40 : 39) : (rThick ? 32 : 31);
                } else if (sym === '遅') {
                    sIdx = isFix ? (rThick ? 42 : 41) : (rThick ? 34 : 33);
                } else if (sym === 'E') {
                    sIdx = isFix ? (rThick ? 44 : 43) : (rThick ? 36 : 35);
                } else if (sym === '8時') {
                    sIdx = isFix ? (rThick ? 46 : 45) : (rThick ? 38 : 37);
                } else if (isZebra) {
                    sIdx = isFix ? (rThick ? 27 : 26) : (rThick ? 25 : 24);
                } else {
                    sIdx = isFix ? (rThick ? 22 : 7) : (rThick ? 21 : 6);
                }
                sheet1 += `\n      <c r="${col}${r}" s="${sIdx}" t="inlineStr"><is><t>${escapeXmlText(sym)}</t></is></c>`;
            }
            const fWork = makeWorkCountFormulaXml(rng);
            const fOff = `COUNTIF(${rng},&quot;休&quot;)+0.5*(COUNTIF(${rng},&quot;○/休&quot;)+COUNTIF(${rng},&quot;〇/休&quot;)+COUNTIF(${rng},&quot;休/○&quot;)+COUNTIF(${rng},&quot;休/〇&quot;))`;
            const fPaid = `COUNTIF(${rng},&quot;有&quot;)+COUNTIF(${rng},&quot;特&quot;)+0.5*(COUNTIF(${rng},&quot;○/有&quot;)+COUNTIF(${rng},&quot;〇/有&quot;)+COUNTIF(${rng},&quot;有/○&quot;)+COUNTIF(${rng},&quot;有/〇&quot;))`;
            const fRef = makeRefHolidayFormulaXml(rng);
            const fEarly = `COUNTIF(${rng},&quot;早&quot;)`;
            const fLate = `COUNTIF(${rng},&quot;遅&quot;)`;
            const fEve = `COUNTIF(${rng},&quot;E&quot;)`;
            const fH8 = `COUNTIF(${rng},&quot;8時&quot;)`;

            sheet1 += `\n      <c r="${colWork}${r}" s="8"><f>${fWork}</f><v>0</v></c>
      <c r="${colOff}${r}" s="8"><f>${fOff}</f><v>0</v></c>
      <c r="${colPaid}${r}" s="8"><f>${fPaid}</f><v>0</v></c>
      <c r="${colRef}${r}" s="8"><f>${fRef}</f><v>0</v></c>
      <c r="${colEarly}${r}" s="8"><f>${fEarly}</f><v>0</v></c>
      <c r="${colLate}${r}" s="8"><f>${fLate}</f><v>0</v></c>
      <c r="${colEve}${r}" s="8"><f>${fEve}</f><v>0</v></c>
      <c r="${colH8}${r}" s="8"><f>${fH8}</f><v>0</v></c>
      <c r="${colRemarks}${r}" s="14" t="inlineStr"><is><t>${escapeXmlText(staffObj.remarks || '')}</t></is></c>
    </row>`;
            return r;
        };

        const appendNumericSummaryRow = (label, dailyVals, styleId = 9, isSubtotal = true, formulaBuilder = null) => {
            const r = nextRow();
            const baseS = (styleId === 9 && !isSubtotal) ? 29 : styleId;
            const thickS = (styleId === 9) ? (isSubtotal ? 28 : 30) : styleId;
            let rowXml = `\n    <row r="${r}" ht="21" customHeight="1">
      <c r="A${r}" s="${thickS}" t="inlineStr"><is><t>${escapeXmlText(label)}</t></is></c>`;
            let totalSum = 0;
            for (let d = 0; d < numDays; d++) {
                const col = toColLetter(2 + d);
                const val = Number((dailyVals[d] || 0).toFixed(2));
                totalSum += val;
                const cellS = isRightThickDay(d) ? thickS : baseS;
                const fStr = formulaBuilder ? formulaBuilder(col, d) : '';
                if (fStr) {
                    rowXml += `\n      <c r="${col}${r}" s="${cellS}"><f>${fStr}</f><v>${val}</v></c>`;
                } else {
                    rowXml += `\n      <c r="${col}${r}" s="${cellS}"><v>${val}</v></c>`;
                }
            }
            const sumVal = Number(totalSum.toFixed(2));
            rowXml += `\n      <c r="${colWork}${r}" s="${baseS}"><f>SUM(${firstDayCol}${r}:${lastDayCol}${r})</f><v>${sumVal}</v></c>`;
            for (let c = 3 + numDays; c <= 10 + numDays; c++) {
                rowXml += `\n      <c r="${toColLetter(c)}${r}" s="${baseS}" t="inlineStr"><is><t>-</t></is></c>`;
            }
            rowXml += `\n    </row>`;
            sheet1 += rowXml;
            return r;
        };

        // ★ Excel動的数式ビルダー群（ver.38.3: 手動修正時にすべての集計セルをリアルタイム自動再計算）
        const compressRowsToRanges = (rows) => {
            if (!rows || rows.length === 0) return [];
            const sorted = [...new Set(rows)].sort((a, b) => a - b);
            const ranges = [];
            let s = sorted[0], e = sorted[0];
            for (let i = 1; i < sorted.length; i++) {
                if (sorted[i] === e + 1) { e = sorted[i]; }
                else { ranges.push([s, e]); s = sorted[i]; e = sorted[i]; }
            }
            ranges.push([s, e]);
            return ranges;
        };

        const makeRealWorkCountRngFormula = (rng) => {
            return `COUNTIF(${rng},&quot;○&quot;)+COUNTIF(${rng},&quot;〇&quot;)+COUNTIF(${rng},&quot;早&quot;)+COUNTIF(${rng},&quot;遅&quot;)+COUNTIF(${rng},&quot;E&quot;)+COUNTIF(${rng},&quot;8時&quot;)+COUNTIF(${rng},&quot;ハヤ&quot;)+COUNTIF(${rng},&quot;オソ&quot;)+COUNTIF(${rng},&quot;イブ&quot;)+0.5*(COUNTIF(${rng},&quot;○/休&quot;)+COUNTIF(${rng},&quot;〇/休&quot;)+COUNTIF(${rng},&quot;休/○&quot;)+COUNTIF(${rng},&quot;休/〇&quot;)+COUNTIF(${rng},&quot;○/有&quot;)+COUNTIF(${rng},&quot;〇/有&quot;)+COUNTIF(${rng},&quot;有/○&quot;)+COUNTIF(${rng},&quot;有/〇&quot;))`;
        };

        const buildColRealFormula = (col, rowEntries) => {
            const fullRows = rowEntries.filter(e => e.factor === 1.0).map(e => e.r);
            const halfRows = rowEntries.filter(e => e.factor === 0.5).map(e => e.r);
            const parts = [];
            compressRowsToRanges(fullRows).forEach(([s, e]) => {
                parts.push(makeRealWorkCountRngFormula(`${col}${s}:${col}${e}`));
            });
            if (halfRows.length > 0) {
                const hParts = compressRowsToRanges(halfRows).map(([s, e]) => makeRealWorkCountRngFormula(`${col}${s}:${col}${e}`));
                parts.push(`0.5*(${hParts.join('+')})`);
            }
            return parts.length > 0 ? parts.join('+') : '0';
        };

        const buildColWorkCountFormula = (col, rows, includeTrip = false) => {
            const ranges = compressRowsToRanges(rows);
            if (ranges.length === 0) return '0';
            return ranges.map(([s, e]) => {
                const rng = `${col}${s}:${col}${e}`;
                const base = makeRealWorkCountRngFormula(rng);
                return includeTrip ? `${base}+COUNTIF(${rng},&quot;出&quot;)+COUNTIF(${rng},&quot;出張&quot;)` : base;
            }).join('+');
        };

        const buildColSymbolCountFormula = (col, rows, syms) => {
            const ranges = compressRowsToRanges(rows);
            if (ranges.length === 0 || !syms || syms.length === 0) return '0';
            const parts = [];
            ranges.forEach(([s, e]) => {
                const rng = `${col}${s}:${col}${e}`;
                syms.forEach(sym => {
                    parts.push(`COUNTIF(${rng},&quot;${escapeXmlText(sym)}&quot;)`);
                });
            });
            return parts.join('+');
        };

        const buildColSumRowRefsFormula = (col, rowNums) => {
            const valid = (rowNums || []).filter(r => r > 0);
            if (valid.length === 0) return '0';
            return valid.map(r => `${col}${r}`).join('+');
        };

        const calcGroupDailyReal = (items, forceFactor = null) => {
            const arr = new Array(numDays).fill(0);
            items.forEach(({ staff, row }) => {
                if (!staff || staff.isUnused) return;
                const factor = (forceFactor !== null) ? forceFactor : (staff.isZeroCount ? 0 : (staff.isHalf ? 0.5 : 1.0));
                for (let d = 0; d < numDays; d++) {
                    const c = row ? row[d] : null;
                    const sym = (c && typeof c === 'object') ? (c.symbol || '') : String(c || '');
                    let w = 0;
                    if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                    else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                    arr[d] += w * factor;
                }
            });
            return arr.map(v => Number(v.toFixed(2)));
        };

        const calcGroupDailyCount = (items, pred) => {
            const arr = new Array(numDays).fill(0);
            items.forEach(({ staff, row }) => {
                if (!staff || staff.isUnused) return;
                for (let d = 0; d < numDays; d++) {
                    const c = row ? row[d] : null;
                    const sym = (c && typeof c === 'object') ? (c.symbol || '') : String(c || '');
                    if (pred(staff, sym)) arr[d]++;
                }
            });
            return arr;
        };

        // タイトル行 (Row 1)
        const rTitle = nextRow();
        sheet1 += `\n    <row r="${rTitle}" ht="26" customHeight="1">
      <c r="A${rTitle}" s="1" t="inlineStr"><is><t>${escapeXmlText(title)}</t></is></c>
    </row>`;

        if (isST) {
            // ★ STテーブル用 Excel (ver.38.3): 上部全階合計(動的数式) → 階ごとの独立表（日付・曜日・スタッフ・階集計[動的数式]）
            const stFloors = [
                { key: '1F', label: '1階ST' },
                { key: '2F', label: '2階ST' },
                { key: '3F', label: '3階ST' },
                { key: '南', label: '南ST' }
            ];
            const allStItems = validStaffIndices.map(s => ({ staff: staffList[s], row: grid[s] || [] }));
            // 2パス生成: 上部サマリー(Row 2..6 + 空行Row 7 = 6行)の後に階別表(Row 8〜)を生成し、行番号を確定させる
            const headerXmlPrefix = sheet1;
            sheet1 = '';
            curRow = 8;
            const floorWorkRows = [], floorRealRows = [], floorEarlyRows = [];

            stFloors.forEach(fl => {
                const flItems = validStaffIndices
                    .filter(s => {
                        const flVal = (staffList[s].floor || '').trim();
                        return flVal === fl.key || flVal.includes(fl.key);
                    })
                    .map(s => ({ staff: staffList[s], row: grid[s] || [] }));
                if (flItems.length === 0) return;
                appendDateHeaderRows(fl.label);
                const rowEntries = flItems.map((it, idx) => {
                    const r = appendStaffRow(it.staff, it.row, idx);
                    const factor = it.staff.isZeroCount ? 0 : (it.staff.isHalf ? 0.5 : 1.0);
                    return { r, factor };
                });
                const flRows = rowEntries.map(e => e.r);
                const rWork = appendNumericSummaryRow(
                    `${fl.label} 出勤人数`,
                    calcGroupDailyCount(flItems, (st, sym) => isWorkSymbol(sym)),
                    9, true, (col) => buildColWorkCountFormula(col, flRows, true)
                );
                const rReal = appendNumericSummaryRow(
                    `${fl.label} 実数`,
                    calcGroupDailyReal(flItems),
                    9, false, (col) => buildColRealFormula(col, rowEntries)
                );
                const rEarly = appendNumericSummaryRow(
                    `${fl.label} 早`,
                    calcGroupDailyCount(flItems, (st, sym) => sym === '早'),
                    10, false, (col) => buildColSymbolCountFormula(col, flRows, ['早'])
                );
                floorWorkRows.push(rWork);
                floorRealRows.push(rReal);
                floorEarlyRows.push(rEarly);
                nextRow(); // 空行
            });
            const bodyXml = sheet1;

            // 上部サマリー（Row 2..7）を正確な行参照数式で生成
            sheet1 = '';
            curRow = 2;
            appendDateHeaderRows('全階合計');
            appendNumericSummaryRow('全階 出勤合計', calcGroupDailyCount(allStItems, (st, sym) => isWorkSymbol(sym)), 9, false, (col) => buildColSumRowRefsFormula(col, floorWorkRows));
            appendNumericSummaryRow('全階 実数合計', calcGroupDailyReal(allStItems), 9, false, (col) => buildColSumRowRefsFormula(col, floorRealRows));
            appendNumericSummaryRow('全階 早', calcGroupDailyCount(allStItems, (st, sym) => sym === '早'), 10, false, (col) => buildColSumRowRefsFormula(col, floorEarlyRows));
            const summaryXml = sheet1;
            sheet1 = headerXmlPrefix + summaryXml + bodyXml;
        } else if (isLife) {
            // ★ 生活期テーブル用 Excel (ver.38.3): 上部全体集計(動的数式) → 管理・訪問・通所・クラーク(Cl1)の独立表＆直下集計(動的数式)
            const jobOrderOfEx = (st) => {
                const jt = (st.jobTitle || '').toUpperCase();
                if (jt === 'PT') return 0;
                if (jt === 'OT') return 1;
                if (jt === 'ST') return 2;
                if (st.lifeSection === '通所') return 3;
                if (st.haSection) return 4;
                if (st.lifeSection === 'Cl2') return 5;
                return 6;
            };
            const lifeGroupsEx = [
                { key: 'kanri', label: '管理', showH8: false, items: [] },
                { key: 'houmon', label: '訪問', showH8: true, items: [] },
                { key: 'tsusho', label: '通所', showH8: false, items: [] },
                { key: 'cl1', label: 'クラーク', showH8: false, items: [] }
            ];
            const lifeOtherEx = [];
            validStaffIndices.forEach(s => {
                const st = staffList[s];
                const it = { staff: st, row: grid[s] || [] };
                const sec = st.lifeSection || '';
                const isHa12 = (st.haSection === 'ハ1' || st.haSection === 'ハ2');
                const isHa34 = (st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
                if (sec === '管理') lifeGroupsEx[0].items.push(it);
                else if (sec === '訪問' || isHa12) lifeGroupsEx[1].items.push(it);
                else if (sec === '通所' || sec === 'Cl2' || isHa34) lifeGroupsEx[2].items.push(it);
                else if (sec === 'Cl1') lifeGroupsEx[3].items.push(it);
                else lifeOtherEx.push(it);
            });
            lifeGroupsEx[1].items.sort((a, b) => jobOrderOfEx(a.staff) - jobOrderOfEx(b.staff));
            lifeGroupsEx[2].items.sort((a, b) => jobOrderOfEx(a.staff) - jobOrderOfEx(b.staff));

            const calcLifeFactor = (st) => {
                const isHa = (st.haSection === 'ハ1' || st.haSection === 'ハ2' || st.haSection === 'ハ3' || st.haSection === 'ハ4' || st.haSection === 'ハ南');
                return st.isZeroCount ? 0 : ((st.isHalf || isHa) ? 0.5 : 1.0);
            };
            const calcLifeGroupReal = (items) => {
                const arr = new Array(numDays).fill(0);
                items.forEach(({ staff, row }) => {
                    const factor = calcLifeFactor(staff);
                    for (let d = 0; d < numDays; d++) {
                        const c = row ? row[d] : null;
                        const sym = (c && typeof c === 'object') ? (c.symbol || '') : String(c || '');
                        let w = 0;
                        if (isWorkSymbol(sym) && sym !== '出' && sym !== '出張') w = 1.0;
                        else if (sym === '○/休' || sym === '休/○' || sym === '○/有' || sym === '有/○' || sym === '〇/休' || sym === '休/〇' || sym === '〇/有' || sym === '有/〇') w = 0.5;
                        arr[d] += w * factor;
                    }
                });
                return arr.map(v => Number(v.toFixed(2)));
            };

            // 2パス生成: 上部サマリー(Row 2..8 + 空行Row 9 = 8行)の後、Row 10〜に各セクション表を生成
            const headerXmlPrefix = sheet1;
            sheet1 = '';
            curRow = 10;
            const lifeSummaryRefs = { houmonWork: 0, houmonReal: 0, houmonH8: 0, tsushoWork: 0, tsushoReal: 0 };

            lifeGroupsEx.forEach(grp => {
                if (grp.items.length === 0) return;
                appendDateHeaderRows(grp.label);
                const rowEntries = grp.items.map((it, idx) => ({
                    r: appendStaffRow(it.staff, it.row, idx),
                    factor: calcLifeFactor(it.staff)
                }));
                const grpRows = rowEntries.map(e => e.r);
                const rWork = appendNumericSummaryRow(
                    `${grp.label} 出勤人数`,
                    calcGroupDailyCount(grp.items, (st, sym) => isWorkSymbol(sym) && sym !== '出' && sym !== '出張'),
                    9, true, (col) => buildColWorkCountFormula(col, grpRows, false)
                );
                const rReal = appendNumericSummaryRow(
                    `${grp.label} 実数`,
                    calcLifeGroupReal(grp.items),
                    9, false, (col) => buildColRealFormula(col, rowEntries)
                );
                let rH8 = 0;
                if (grp.showH8) {
                    rH8 = appendNumericSummaryRow(
                        `${grp.label} 8時`,
                        calcGroupDailyCount(grp.items, (st, sym) => sym === '8時'),
                        13, false, (col) => buildColSymbolCountFormula(col, grpRows, ['8時'])
                    );
                }
                if (grp.key === 'houmon') {
                    lifeSummaryRefs.houmonWork = rWork;
                    lifeSummaryRefs.houmonReal = rReal;
                    lifeSummaryRefs.houmonH8 = rH8;
                } else if (grp.key === 'tsusho') {
                    lifeSummaryRefs.tsushoWork = rWork;
                    lifeSummaryRefs.tsushoReal = rReal;
                }
                nextRow(); // 空行
            });
            if (lifeOtherEx.length > 0) {
                appendDateHeaderRows('その他');
                lifeOtherEx.forEach((it, idx) => appendStaffRow(it.staff, it.row, idx));
                nextRow();
            }
            const bodyXml = sheet1;

            sheet1 = '';
            curRow = 2;
            appendDateHeaderRows('全体集計');
            appendNumericSummaryRow('訪問出勤人数合計', calcGroupDailyCount(lifeGroupsEx[1].items, (st, sym) => isWorkSymbol(sym) && sym !== '出' && sym !== '出張'), 9, false, (col) => buildColSumRowRefsFormula(col, [lifeSummaryRefs.houmonWork]));
            appendNumericSummaryRow('訪問実数合計', calcLifeGroupReal(lifeGroupsEx[1].items), 9, false, (col) => buildColSumRowRefsFormula(col, [lifeSummaryRefs.houmonReal]));
            appendNumericSummaryRow('通所出勤人数合計', calcGroupDailyCount(lifeGroupsEx[2].items, (st, sym) => isWorkSymbol(sym) && sym !== '出' && sym !== '出張'), 9, false, (col) => buildColSumRowRefsFormula(col, [lifeSummaryRefs.tsushoWork]));
            appendNumericSummaryRow('通所実数合計', calcLifeGroupReal(lifeGroupsEx[2].items), 9, false, (col) => buildColSumRowRefsFormula(col, [lifeSummaryRefs.tsushoReal]));
            appendNumericSummaryRow('訪問8時', calcGroupDailyCount(lifeGroupsEx[1].items, (st, sym) => sym === '8時'), 13, false, (col) => buildColSumRowRefsFormula(col, [lifeSummaryRefs.houmonH8]));
            const summaryXml = sheet1;
            sheet1 = headerXmlPrefix + summaryXml + bodyXml;
        } else {
            // ★ 一般病棟（1階〜3階・南）用 Excel (ver.38.3 添付4準拠・全集計動的Excel数式完全連動):
            //   1. 最上部に全体集計（全体総数・PT総数・OT総数・ST総数・ﾊｰﾌﾏﾝ実数・8時・早・遅・E・役職者・スケジューラー・専従）
            //   2. 係長（isSectionChief）は1人で独立した1つの表に分離
            //   3. 各チーム・ST・ハーフマンごとに「日付・曜日ヘッダー → スタッフ行 → 合計行(動的数式)」の独立表を出力
            const floorPrefix = currentFloor ? currentFloor.replace('F', '階') : '';
            const isSouthEx = (currentFloor === '南' || appConfig.deptId === 'south');

            const poAllItems = validStaffIndices.map(s => ({ s, staff: staffList[s], row: grid[s] || [] }));
            const stLinkedItems = (linkedStStaffData && linkedStStaffData.staffList)
                ? linkedStStaffData.staffList.map((st, idx) => ({ staff: st, row: (linkedStStaffData.grid && linkedStStaffData.grid[idx]) || [] }))
                : [];
            const haLinkedItems = (linkedLifeStaffData && linkedLifeStaffData.staffList)
                ? linkedLifeStaffData.staffList.map((st, idx) => ({ staff: st, row: (linkedLifeStaffData.grid && linkedLifeStaffData.grid[idx]) || [] }))
                : [];

            const ptAllItems = poAllItems.filter(it => (it.staff.section || '').includes('PT'));
            const otAllItems = poAllItems.filter(it => (it.staff.section || '').includes('OT'));
            const allWithStHa = [...poAllItems, ...stLinkedItems];

            const ptReal = calcGroupDailyReal(ptAllItems);
            const otReal = calcGroupDailyReal(otAllItems);
            const stReal = calcGroupDailyReal(stLinkedItems);
            const haReal = calcGroupDailyReal(haLinkedItems, 0.5);
            const grandReal = new Array(numDays).fill(0).map((_, d) => Number((ptReal[d] + otReal[d] + stReal[d] + haReal[d]).toFixed(2)));

            // 係長を1人独立表へ分離し、残りをチーム別にグルーピング
            const chiefs = poAllItems.filter(it => it.staff.isSectionChief);
            const nonChiefs = poAllItems.filter(it => !it.staff.isSectionChief);
            const ptChiefs = chiefs.filter(it => (it.staff.section || '').includes('PT'));
            const otChiefs = chiefs.filter(it => !(it.staff.section || '').includes('PT'));

            const tablesToRender = [];
            const secDefs = isSouthEx
                ? [
                    { label: `${floorPrefix}PT(2チーム)`, aliases: ['PT 2', 'PT A'], isPT: true },
                    { label: `${floorPrefix}PT(3チーム)`, aliases: ['PT 3', 'PT B'], isPT: true },
                    { label: `${floorPrefix}OT(2チーム)`, aliases: ['OT 2', 'OT A'], isPT: false },
                    { label: `${floorPrefix}OT(3チーム)`, aliases: ['OT 3', 'OT B'], isPT: false }
                ]
                : [
                    { label: `${floorPrefix}PT(Aチーム)`, aliases: ['PT A'], isPT: true },
                    { label: `${floorPrefix}PT(Bチーム)`, aliases: ['PT B'], isPT: true },
                    { label: `${floorPrefix}OT(Aチーム)`, aliases: ['OT A'], isPT: false },
                    { label: `${floorPrefix}OT(Bチーム)`, aliases: ['OT B'], isPT: false }
                ];

            const usedSet = new Set();
            ptChiefs.forEach(c => {
                tablesToRender.push({ label: `${floorPrefix}PT(管理)`, items: [c], forceFactor: null, category: 'PT', isPO: true });
            });
            secDefs.filter(d => d.isPT).forEach(def => {
                const items = nonChiefs.filter(it => {
                    const hit = def.aliases.includes((it.staff.section || '').trim());
                    if (hit) usedSet.add(it.s);
                    return hit;
                });
                if (items.length > 0) tablesToRender.push({ label: def.label, items, forceFactor: null, category: 'PT', isPO: true });
            });
            otChiefs.forEach(c => {
                tablesToRender.push({ label: `${floorPrefix}OT(管理)`, items: [c], forceFactor: null, category: 'OT', isPO: true });
            });
            secDefs.filter(d => !d.isPT).forEach(def => {
                const items = nonChiefs.filter(it => {
                    const hit = def.aliases.includes((it.staff.section || '').trim());
                    if (hit) usedSet.add(it.s);
                    return hit;
                });
                if (items.length > 0) tablesToRender.push({ label: def.label, items, forceFactor: null, category: 'OT', isPO: true });
            });
            const restItems = nonChiefs.filter(it => !usedSet.has(it.s));
            if (restItems.length > 0) tablesToRender.push({ label: `${floorPrefix}その他`, items: restItems, forceFactor: null, category: 'OTHER', isPO: true });

            if (stLinkedItems.length > 0) {
                tablesToRender.push({ label: `${floorPrefix}ST`, items: stLinkedItems, forceFactor: null, category: 'ST', isPO: false });
            }
            if (haLinkedItems.length > 0) {
                tablesToRender.push({ label: `${floorPrefix}応援ハーフマン`, items: haLinkedItems, forceFactor: 0.5, category: 'HA', isPO: false });
            }

            // 2パス生成: 上部サマリー行数を先に確定
            // Row 2..3: ヘッダー(2行), サマリー本体(11行 + ハーフマンあれば1行) + 空行1行
            const hasHa = haLinkedItems.length > 0;
            const summaryLineCount = 2 + 11 + (hasHa ? 1 : 0) + 1; // 14行 or 15行
            const bodyStartRow = 2 + summaryLineCount; // Row 16 or Row 17

            const headerXmlPrefix = sheet1;
            sheet1 = '';
            curRow = bodyStartRow;

            const ptSumRows = [], otSumRows = [], stSumRows = [], haSumRows = [], otherSumRows = [];
            const poRowsAll = [], poAndStRowsAll = [], roleRows = [], schedRows = [], fullTimeRows = [];

            tablesToRender.forEach(tbl => {
                appendDateHeaderRows(tbl.label);
                const rowEntries = tbl.items.map((it, idx) => {
                    const r = appendStaffRow(it.staff, it.row, idx);
                    const factor = (tbl.forceFactor !== null) ? tbl.forceFactor : (it.staff.isZeroCount ? 0 : (it.staff.isHalf ? 0.5 : 1.0));
                    if (tbl.isPO) {
                        poRowsAll.push(r);
                        poAndStRowsAll.push(r);
                        if (it.staff.canSched) schedRows.push(r);
                    } else if (tbl.category === 'ST') {
                        poAndStRowsAll.push(r);
                    }
                    if (tbl.isPO || tbl.category === 'ST') {
                        if (it.staff.isSectionChief || it.staff.isChief || it.staff.isSubChief) roleRows.push(r);
                        if (it.staff.isFullTime) fullTimeRows.push(r);
                    }
                    return { r, factor };
                });
                const rSum = appendNumericSummaryRow(
                    `${tbl.label}合計`,
                    calcGroupDailyReal(tbl.items, tbl.forceFactor),
                    9, true, (col) => buildColRealFormula(col, rowEntries)
                );
                if (tbl.category === 'PT') ptSumRows.push(rSum);
                else if (tbl.category === 'OT') otSumRows.push(rSum);
                else if (tbl.category === 'ST') stSumRows.push(rSum);
                else if (tbl.category === 'HA') haSumRows.push(rSum);
                else otherSumRows.push(rSum);
                nextRow(); // 空行
            });
            const bodyXml = sheet1;

            // パス2: 上部サマリーブロックを Row 2 から動的数式で生成
            sheet1 = '';
            curRow = 2;
            appendDateHeaderRows('全体集計');
            const rGrandRow = 4; // 全体総数
            const rPtTotal = 5;  // PT総数
            const rOtTotal = 6;  // OT総数
            const rStTotal = 7;  // ST総数
            const rHaTotal = hasHa ? 8 : 0; // ﾊｰﾌﾏﾝ実数
            const grandRefRows = [rPtTotal, rOtTotal, rStTotal];
            if (hasHa) grandRefRows.push(rHaTotal);
            if (otherSumRows.length > 0) otherSumRows.forEach(rr => grandRefRows.push(rr));

            appendNumericSummaryRow('全体総数', grandReal, 9, false, (col) => buildColSumRowRefsFormula(col, grandRefRows));
            appendNumericSummaryRow('PT総数', ptReal, 9, false, (col) => buildColSumRowRefsFormula(col, ptSumRows));
            appendNumericSummaryRow('OT総数', otReal, 9, false, (col) => buildColSumRowRefsFormula(col, otSumRows));
            appendNumericSummaryRow('ST総数', stReal, 9, false, (col) => buildColSumRowRefsFormula(col, stSumRows));
            if (hasHa) appendNumericSummaryRow('ﾊｰﾌﾏﾝ実数', haReal, 9, false, (col) => buildColSumRowRefsFormula(col, haSumRows));
            appendNumericSummaryRow('8時', calcGroupDailyCount(poAllItems, (st, sym) => sym === '8時'), 13, false, (col) => buildColSymbolCountFormula(col, poRowsAll, ['8時']));
            appendNumericSummaryRow('早', calcGroupDailyCount(allWithStHa, (st, sym) => sym === '早'), 10, false, (col) => buildColSymbolCountFormula(col, poAndStRowsAll, ['早']));
            appendNumericSummaryRow('遅', calcGroupDailyCount(allWithStHa, (st, sym) => sym === '遅'), 11, false, (col) => buildColSymbolCountFormula(col, poAndStRowsAll, ['遅']));
            appendNumericSummaryRow('E', calcGroupDailyCount(allWithStHa, (st, sym) => sym === 'E'), 12, false, (col) => buildColSymbolCountFormula(col, poAndStRowsAll, ['E']));
            appendNumericSummaryRow('役職者', calcGroupDailyCount(allWithStHa, (st, sym) => (st.isSectionChief || st.isChief || st.isSubChief) && isWorkSymbol(sym) && sym !== '出' && sym !== '出張'), 9, false, (col) => buildColWorkCountFormula(col, roleRows, false));
            appendNumericSummaryRow('スケジューラー', calcGroupDailyCount(poAllItems, (st, sym) => st.canSched && (sym === '○' || sym === '〇')), 9, false, (col) => buildColSymbolCountFormula(col, schedRows, ['○', '〇']));
            appendNumericSummaryRow('専従', calcGroupDailyCount(allWithStHa, (st, sym) => st.isFullTime && isWorkSymbol(sym) && sym !== '出' && sym !== '出張'), 9, false, (col) => buildColWorkCountFormula(col, fullTimeRows, false));
            const summaryXml = sheet1;
            sheet1 = headerXmlPrefix + summaryXml + bodyXml;
        }

        sheet1 += `\n  </sheetData>
  <pageMargins left="0.2" right="0.2" top="0.3" bottom="0.3" header="0.1" footer="0.1"/>
  <pageSetup paperSize="8" orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

        const files = [
            { name: '[Content_Types].xml', data: contentTypes },
            { name: '_rels/.rels', data: rels },
            { name: 'xl/workbook.xml', data: workbook },
            { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
            { name: 'xl/styles.xml', data: styles },
            { name: 'xl/worksheets/sheet1.xml', data: sheet1 }
        ];

        const zipBuf = createZipUint8Array(files);
        const blob = new Blob([zipBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        // ★ ユーザー指示 (ver.39.0): スプレッドシート出力時はテーブル名をファイル名先頭に付与（例: 1階_4月1日～4月28日勤務表.xlsx）
        const excelTablePrefix = isST
            ? 'ST'
            : (isLife
                ? '生活期'
                : (isMaster
                    ? 'マスター'
                    : (currentFloor ? currentFloor.replace('F', '階') : '')));
        const baseCleanName = `${safeTitle.replace(/\s+/g, '')}.xlsx`;
        const finalExcelFileName = excelTablePrefix ? `${excelTablePrefix}_${baseCleanName}` : baseCleanName;
        link.setAttribute('download', finalExcelFileName);
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
            if (document.body.contains(link)) document.body.removeChild(link);
            URL.revokeObjectURL(url);
        }, 2000);
        showToast('📊 本物のExcelファイル（.xlsx）をダウンロードしました！（A3横・1ページ印刷設定・動的数式・赤字太字付き）');
    }
    // 初期起動（直前に作業していた期間、または保存データを自動復元）
    initStaffData();
    loadStaffMaster(); // ★ スタッフの基本属性・トグル設定（係長/主任/副主任/0.5/専従/所属/備考等）を確実に復元

    const defaultDate = document.getElementById('termStartDate')?.value || '2026-04-01';
    // ★ パターンA: オンライン(Vercel等)およびマスターは全階ターム連動、病院共有フォルダ(file:)では各階完全独立！
    const chosenDate = shouldSyncGlobalTerm
        ? (localStorage.getItem(STORAGE_KEY_GLOBAL_CURRENT_TERM) || localStorage.getItem('shift_schedule_current_start_date') || localStorage.getItem(STORAGE_KEY_LAST_ACTIVE) || defaultDate)
        : (localStorage.getItem(STORAGE_KEY_LAST_ACTIVE) || defaultDate);
    const matchedTerm = findTermByStartDate(chosenDate);
    const targetDate = matchedTerm ? matchedTerm.startDate : defaultDate;

    currentWorkingStartDate = targetDate;
    const dateInput = document.getElementById('termStartDate');
    if (dateInput) dateInput.value = targetDate;

    // ★ 13ターム選択プルダウンの初期化とイベント登録
    initTermSelector();
    // ★ 生活期テーブルでは「✨ 特殊勤務を入れる」ボタンは不要のため完全非表示化
    if (isLife) {
        const specBtn = document.getElementById('assignSpecialDutiesBtn');
        if (specBtn) specBtn.style.display = 'none';
        const fSpecBtn = document.getElementById('forceAssignSpecialBtn');
        if (fSpecBtn) fSpecBtn.style.display = 'none';
    }


    // ★ 病棟テーブル起動時、STおよび生活期ハ応援連携データを確実に初期ロード
    if (!isST && !isLife && currentFloor) {
        loadLinkedSTData(targetDate);
        loadLinkedLifeData(targetDate);
    }

    if (localStorage.getItem(`${STORAGE_KEY_PREFIX}${targetDate}`) || localStorage.getItem(`shift_schedule_term_${targetDate}`)) {
        loadTermFromStorage(targetDate);
    } else {
        const term = getTermInfo();

        const stdHolidaySelect = document.getElementById('standardHolidaySelect');
        if (stdHolidaySelect) stdHolidaySelect.value = term.isTerm13 ? '8.5' : '8.0';
        dayOffsets = createDefaultDayOffsets(term.dates);
        renderInputTable();
        clearOutputTables();
        saveStaffMaster();
        // ★ 起動時の白紙自動保存は廃止（共有フォルダ・クラウドにある既存データのタイムスタンプ破壊を防止）
    }
    renderSavedTermsSelect();

    // ★ テーブル切替バー（dept-nav-container）の表示・非表示制御:
    // マスターテーブル自身（isMaster）、またはマスターテーブルから明示的に遷移してきた統括管理者（?from=master かつ auth_master === 'true'）の場合のみ、
    // テーブル切替バーを表示し、マスターテーブルや他フロアへ自由に行ったり来たりできるようにする。
    // 単独病棟起動時（各病棟バッチから起動、from=master なし）は、ブラウザ内のセッション記憶に関係なく絶対に非表示（display: none）を保ち、
    // 他病棟への行き来ボタンを物理的に完全消滅させて自病棟専用画面として隔離する！
    const deptNavContainer = document.querySelector('.dept-nav-container');
    if (deptNavContainer) {
        const urlParams = new URLSearchParams(window.location.search);
        const isMasterNavigated = (urlParams.get('from') === 'master') && (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('auth_master') === 'true');
        const showDeptNav = isMaster || isMasterNavigated;
        if (showDeptNav) {
            deptNavContainer.classList.remove('hidden-nav');
            deptNavContainer.style.setProperty('display', 'flex', 'important');
            // ★ 内部リンクにも ?from=master と選択中ターム(&term=)を維持して相互往来可能にする
            if (typeof updateMasterNavLinks === 'function') {
                updateMasterNavLinks(currentWorkingStartDate);
            }
        } else {
            deptNavContainer.classList.add('hidden-nav');
            deptNavContainer.style.setProperty('display', 'none', 'important');
        }
    }

    if (isMaster) {
        renderMasterIntegrationView();
        switchTab('checkTab');
    }

    // ★ 起動時にクラウドから最新データ（トグル設定・勤務表）を自動同期！
    pullStateFromCloud(true, false);

    // ★ ヘッダーの「🔄 最新同期」ボタン
    const manualSyncBtn = document.getElementById('manualCloudSyncBtn');
    if (manualSyncBtn) {
        manualSyncBtn.addEventListener('click', () => {
            pullStateFromCloud(false, true);
        });
    }

    // ★ タブが非表示になった瞬間に未送信のローカル変更があれば直ちにクラウドへフラッシュ同期
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            if (cloudSyncTimer) {
                clearTimeout(cloudSyncTimer);
                cloudSyncTimer = null;
                pushStateToCloud(false);
            }
        }
    });

    // ★ タブを離れる直前や別ページ（PO病棟等）へ移動する直前に、未送信のクラウド同期があれば即座に送信
    const flushCloudSync = () => {
        if (cloudSyncTimer) {
            clearTimeout(cloudSyncTimer);
            cloudSyncTimer = null;
            pushStateToCloud(false);
        }
    };
    window.addEventListener('pagehide', flushCloudSync);
    window.addEventListener('beforeunload', flushCloudSync);

    // ★ ユーザー指示 (ver.36.6): 院内ローカル環境（127.0.0.1 / localhost）専用
    // 1) ブラウザを「×」で閉じた際にサーバーを自動安全終了（画面遷移・リロード・他タブ稼働時は自動キャンセル）
    // 2) 長時間スリープ等でサーバーとの接続が切れた場合、画面中央に目立つ警告ポップアップを表示して誤作業を物理防止
    (function initLocalServerHeartbeat() {
        if (typeof window === 'undefined' || !window.location) return;
        const host = window.location.hostname;
        if (host !== '127.0.0.1' && host !== 'localhost') return;

        let consecutiveFails = 0;

        function showServerDisconnectModal() {
            let modal = document.getElementById('serverDisconnectModal');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'serverDisconnectModal';
                modal.style.cssText = 'position:fixed; inset:0; z-index:999999; background:rgba(15,23,42,0.72); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:16px;';
                modal.innerHTML = `
                    <div style="background:#ffffff; border-radius:14px; max-width:500px; width:100%; box-shadow:0 24px 60px rgba(0,0,0,0.4); overflow:hidden; border:2px solid #dc2626; font-family:inherit;">
                        <div style="background:linear-gradient(135deg,#dc2626,#b91c1c); color:#ffffff; padding:18px 22px; display:flex; align-items:center; gap:10px;">
                            <span style="font-size:1.7rem; line-height:1;">⚠️</span>
                            <div>
                                <div style="font-size:1.12rem; font-weight:800; letter-spacing:0.02em;">院内データサーバーとの接続が切れました</div>
                                <div style="font-size:0.78rem; opacity:0.92; margin-top:2px;">このままでは共有フォルダへ保存されません</div>
                            </div>
                        </div>
                        <div style="padding:20px 22px; color:#1e293b; font-size:0.92rem; line-height:1.65;">
                            <p style="margin:0 0 12px 0;">PCの長時間スリープ、またはデータサーバーの停止により通信が切断されました。</p>
                            <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:14px 16px;">
                                <div style="font-weight:800; color:#991b1b; margin-bottom:6px;">📌 対処方法（必ず実施してください）</div>
                                <ol style="margin:0; padding-left:20px; color:#7f1d1d; font-weight:600;">
                                    <li style="margin-bottom:4px;">一度この画面を右上の <strong>「×」</strong> で閉じてください。</li>
                                    <li>フォルダ内の <strong>起動アイコン（①1階病棟 〜 ⑦マスターテーブル）</strong> から開き直してください。</li>
                                </ol>
                            </div>
                        </div>
                    </div>
                `;
                document.body.appendChild(modal);
            }
            modal.style.display = 'flex';
        }

        function hideServerDisconnectModal() {
            const modal = document.getElementById('serverDisconnectModal');
            if (modal) modal.style.display = 'none';
        }

        async function sendHeartbeat() {
            // バックグラウンド（別アプリ操作中・スリープ中）は誤検知防止のため失敗カウントを進めない
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
            try {
                const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
                const tId = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
                const resp = await fetch(`/api/heartbeat?t=${Date.now()}`, {
                    method: 'GET',
                    cache: 'no-store',
                    signal: ctrl ? ctrl.signal : undefined
                });
                if (tId) clearTimeout(tId);
                if (resp && resp.ok) {
                    consecutiveFails = 0;
                    hideServerDisconnectModal();
                } else {
                    consecutiveFails++;
                    if (consecutiveFails >= 3) showServerDisconnectModal();
                }
            } catch (e) {
                consecutiveFails++;
                if (consecutiveFails >= 3) showServerDisconnectModal();
            }
        }

        // 初回送信および5秒間隔ハートビート（自動生成・一括保存の瞬間負荷で誤検知しない余裕設計）
        sendHeartbeat();
        setInterval(sendHeartbeat, 5000);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                sendHeartbeat();
            }
        });

        // タブ閉鎖時に終了予約を送信（画面遷移・他タブ稼働時は次のハートビートで自動キャンセル）
        const notifyTabClose = () => {
            try {
                if (navigator.sendBeacon) {
                    navigator.sendBeacon('/api/tab_close');
                }
            } catch (e) {}
        };
        window.addEventListener('pagehide', notifyTabClose);
        window.addEventListener('beforeunload', notifyTabClose);
    })();


// ★ ユーザー指示: コピペモード（セル選択 Ctrl+C / Ctrl+V またはクリック貼付、全テーブルでデフォルトON）
    const syncInitialCopyModeBtns = () => {
        const allCopyBtns = document.querySelectorAll('#copyModeToggleBtn, .copy-mode-btn');
        allCopyBtns.forEach(b => {
            if (isCopyMode) {
                b.classList.remove('btn-outline-primary');
                b.classList.add('btn-primary');
                b.textContent = '📋 コピペモードON';
            } else {
                b.classList.remove('btn-primary');
                b.classList.add('btn-outline-primary');
                b.textContent = '📋 コピペモード';
            }
        });
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', syncInitialCopyModeBtns);
    } else {
        syncInitialCopyModeBtns();
    }

    document.addEventListener('click', (e) => {
        const toggleBtn = e.target.closest('#copyModeToggleBtn, .copy-mode-btn');
        if (toggleBtn) {
            isCopyMode = !isCopyMode;
            const allCopyBtns = document.querySelectorAll('#copyModeToggleBtn, .copy-mode-btn');
            if (isCopyMode) {
                allCopyBtns.forEach(b => {
                    b.classList.remove('btn-outline-primary');
                    b.classList.add('btn-primary');
                    b.textContent = '📋 コピペモードON';
                });
                showToast('📋 コピペモードON: セルをクリックして選択し、Ctrl+C でコピー、Ctrl+V で貼り付けを行ってください');
            } else {
                allCopyBtns.forEach(b => {
                    b.classList.remove('btn-primary');
                    b.classList.add('btn-outline-primary');
                    b.textContent = '📋 コピペモード';
                });
                if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
                selectedCopyCell = null;
                clipboardSymbol = null;
                showToast('📋 コピペモードOFF');
            }
        }
    });

    // ★ ユーザー指示 (ver.44.1): コピペモード貼り付け共通処理（希望勤務/赤字セル上書き時は必ず確認モーダルを表示）
    function applyCopyModePaste(activeCell, rawNewSym, toastSuffix = '') {
        if (!activeCell) return;
        const newSym = String(rawNewSym ?? '').trim().replace(/[◦•･◯〇●]/g, '○');
        const oldSym = (activeCell.dataset.sym !== undefined && activeCell.dataset.sym !== '')
            ? activeCell.dataset.sym
            : activeCell.textContent.trim();

        // 1. マスターテーブルの展開セル（.master-editable-cell）への貼り付け
        if (activeCell.classList.contains('master-editable-cell')) {
            const isMasterFixed = activeCell.classList.contains('fixed-cell');
            const executeMasterPaste = () => {
                updateMasterIntegrationCell(activeCell, newSym);
                showToast(`📋 【${newSym || '空欄'}】を貼り付けました${toastSuffix}`);
            };
            if (isMasterFixed && oldSym !== newSym && typeof showConfirmEditFixedModal === 'function') {
                const dayIdx = parseInt(activeCell.dataset.day, 10);
                const term = getTermInfo();
                const dateInfo = (!isNaN(dayIdx) && term && term.dates && term.dates[dayIdx]) ? term.dates[dayIdx] : null;
                showConfirmEditFixedModal({
                    staffId: activeCell.dataset.staffId || '',
                    staffName: activeCell.dataset.staffName || 'スタッフ',
                    dateLabel: dateInfo ? `${dateInfo.label} (${dateInfo.weekday})` : `${dayIdx + 1}日目`,
                    oldSym: oldSym || '（空欄）',
                    newSym: newSym || '（空欄）'
                }, executeMasterPaste);
            } else {
                executeMasterPaste();
            }
            return;
        }

        const s = parseInt(activeCell.dataset.s, 10);
        const d = parseInt(activeCell.dataset.d, 10);
        const type = activeCell.dataset.type;

        // 2. 通常テーブルの固定希望（赤字・isFixed）セル判定
        let isFixedTarget = activeCell.classList.contains('fixed-cell');
        if (!isFixedTarget && !isNaN(s) && !isNaN(d) && lastSolveResult && lastSolveResult.grid && lastSolveResult.grid[s] && lastSolveResult.grid[s][d]) {
            const c = lastSolveResult.grid[s][d];
            const isRef = isRefreshHolidaySymbol(c.symbol || '');
            if (c.isFixed && !isRef) isFixedTarget = true;
        }

        const executeNormalPaste = () => {
            pushHistory();

            // 入力データ（staffList）の更新
            if (!isNaN(s) && staffList[s]) {
                if (type === 'prev') {
                    const p = parseInt(activeCell.dataset.p, 10);
                    if (!isNaN(p)) staffList[s].prevDays[p] = newSym;
                } else if (!isNaN(d)) {
                    staffList[s].days[d] = newSym;
                }
            }

            // 出力データ（lastSolveResult / lastScheduler）の更新
            let updatedOutput = false;
            if (!isNaN(s) && !isNaN(d)) {
                if (lastSolveResult && lastSolveResult.grid && lastSolveResult.grid[s] && lastSolveResult.grid[s][d]) {
                    lastSolveResult.grid[s][d].symbol = newSym;
                    updatedOutput = true;
                }
                if (lastScheduler && lastScheduler.grid && lastScheduler.grid[s] && lastScheduler.grid[s][d]) {
                    lastScheduler.grid[s][d].symbol = newSym;
                    updatedOutput = true;
                }
            }

            activeCell.textContent = newSym;
            applySpecialDutyCellClass(activeCell, newSym);

            // リアルタイム再集計＆画面再描画
            const activeTabId = document.querySelector('.tab-panel.active')?.id;
            if (updatedOutput && lastScheduler) {
                const newStats = lastScheduler.calculateStats();
                if (lastSolveResult) lastSolveResult.stats = newStats;
                renderOutputTable(lastSolveResult.grid, newStats);
                if (typeof renderStatsDashboard === 'function') renderStatsDashboard(newStats);
                if (activeTabId === 'outputTab' && typeof checkWorkAreaConstraints === 'function') {
                    checkWorkAreaConstraints(false);
                } else if (activeTabId === 'checkTab' && typeof checkFinalConstraints === 'function') {
                    checkFinalConstraints(false);
                }
            } else if (activeTabId === 'inputTab') {
                renderInputTable();
            }

            if (isMaster && typeof renderMasterIntegrationView === 'function') {
                renderMasterIntegrationView();
            }

            // 貼り付け後もセルの選択表示（.copy-selected-cell）を維持
            if (selectedCopyCell) selectedCopyCell.classList.remove('copy-selected-cell');
            const activePanel = document.querySelector('.tab-panel.active');
            const selector = (type === 'prev')
                ? `.day-cell[data-type="prev"][data-s="${s}"][data-p="${activeCell.dataset.p}"]`
                : `.day-cell[data-s="${s}"][data-d="${d}"]`;
            const newActiveCell = (activePanel ? activePanel.querySelector(selector) : null) || document.querySelector(selector) || activeCell;
            if (newActiveCell) {
                newActiveCell.classList.add('copy-selected-cell');
                selectedCopyCell = newActiveCell;
            }

            saveCurrentTermToStorage();
            showToast(`📋 【${newSym || '空欄'}】を貼り付けました${toastSuffix}`);
        };

        if (isFixedTarget && oldSym !== newSym && typeof showConfirmEditFixedModal === 'function') {
            const term = getTermInfo();
            const dateInfo = (!isNaN(d) && term && term.dates && term.dates[d]) ? term.dates[d] : null;
            const staff = (!isNaN(s) && staffList[s]) ? staffList[s] : { id: '', name: 'スタッフ' };
            showConfirmEditFixedModal({
                staffId: staff.id,
                staffName: staff.name,
                dateLabel: dateInfo ? `${dateInfo.label} (${dateInfo.weekday})` : `${d + 1}日目`,
                oldSym: oldSym || '（空欄）',
                newSym: newSym || '（空欄）'
            }, executeNormalPaste);
        } else {
            executeNormalPaste();
        }
    }

    // キーボードショートカット Ctrl+C / Ctrl+V
    // ★ ユーザー指示: クリックによる誤貼り付けを廃止し、Ctrl+Cでコピー、Ctrl+Vで貼り付けを確実に実行
    window.addEventListener('keydown', (e) => {
        if (!isCopyMode) return;
        const activeCell = selectedCopyCell || document.querySelector('.copy-selected-cell') || (document.activeElement && (document.activeElement.classList.contains('day-cell') || document.activeElement.classList.contains('master-editable-cell')) ? document.activeElement : null);
        
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
            if (activeCell) {
                clipboardSymbol = activeCell.textContent.trim();
                // 既存のコピー元枠を解除し、現在のセルにコピー元枠（破線太枠）を固定
                document.querySelectorAll('.copied-source-cell').forEach(c => c.classList.remove('copied-source-cell'));
                activeCell.classList.add('copied-source-cell');
                showToast(`📋 【${clipboardSymbol || '空欄'}】をコピーしました (Ctrl+C) ➔ 貼り付けたいセルを選択して Ctrl+V`);
                e.preventDefault();
            }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
            if (activeCell && clipboardSymbol !== null) {
                applyCopyModePaste(activeCell, clipboardSymbol, ' (Ctrl+V)');
                e.preventDefault();
            }
        }
    });

    // ★ ユーザー指示: クリップボード paste イベント対応（Excel等からの貼付けも100%サポート）
    window.addEventListener('paste', (e) => {
        if (!isCopyMode) return;
        const activeCell = selectedCopyCell || document.querySelector('.copy-selected-cell') || (document.activeElement && (document.activeElement.classList.contains('day-cell') || document.activeElement.classList.contains('master-editable-cell')) ? document.activeElement : null);
        if (!activeCell) return;

        let pastedText = '';
        if (e.clipboardData) {
            pastedText = e.clipboardData.getData('text') || '';
        }
        pastedText = pastedText.trim();
        if (!pastedText && clipboardSymbol !== null) {
            pastedText = clipboardSymbol;
        }
        if (!pastedText && pastedText !== '') return;

        pastedText = pastedText.replace(/[◦•･◯〇●]/g, '○');
        clipboardSymbol = pastedText;
        applyCopyModePaste(activeCell, pastedText, '');
        e.preventDefault();
    });


    // ★ ユーザー指示: マスターテーブルでも他テーブル（PO/各病棟）と同様に確実にタームを選択・即時切替可能にする！
    function initMasterTermSelect() {
        const masterSel = document.getElementById('masterTermSelect');
        if (!masterSel) return;

        const curStart = localStorage.getItem(STORAGE_KEY_GLOBAL_CURRENT_TERM) || currentWorkingStartDate || localStorage.getItem('shift_schedule_current_start_date') || '2026-04-01';

        masterSel.innerHTML = '';
        GLOBAL_TERMS.forEach(term => {
            const opt = document.createElement('option');
            opt.value = term.startDate;
            opt.textContent = term.label;
            if (term.startDate === curStart) opt.selected = true;
            masterSel.appendChild(opt);
        });

        // 終了日・バッジの初期表示更新
        const updateTermBadges = (startDateStr) => {
            const termDef = findTermByStartDate(startDateStr);
            if (termDef) {
                const endDisplay = document.getElementById('termEndDateDisplay');
                if (endDisplay) endDisplay.textContent = termDef.endDate;
                const badge = document.getElementById('termLabelBadge');
                if (badge) badge.textContent = `【${termDef.year}年度 第${termDef.termNo}ターム】`;
                const daysBadge = document.getElementById('termDaysBadge');
                if (daysBadge) daysBadge.textContent = `${termDef.numDays}日間`;
            }
        };
        updateTermBadges(curStart);

        masterSel.onchange = async (e) => {
            const newStart = e.target.value;
            if (!newStart) return;

            currentWorkingStartDate = newStart;
            localStorage.setItem(STORAGE_KEY_GLOBAL_CURRENT_TERM, newStart);
            localStorage.setItem('shift_schedule_current_start_date', newStart);
            localStorage.setItem(STORAGE_KEY_LAST_ACTIVE, newStart);
            try {
                const u = new URL(window.location.href);
                u.searchParams.set('term', newStart);
                window.history.replaceState({}, '', u.toString());
            } catch (e) {}
            if (typeof updateMasterNavLinks === 'function') {
                updateMasterNavLinks(newStart);
            }

            // hidden input も更新
            const dateInput = document.getElementById('termStartDate');
            if (dateInput) dateInput.value = newStart;

            // termSelect（もし存在すれば）も同期
            const otherTermSel = document.getElementById('termSelect');
            if (otherTermSel && otherTermSel !== masterSel) otherTermSel.value = newStart;

            updateTermBadges(newStart);

            const curTermDef = findTermByStartDate(newStart);
            const selText = (masterSel.options && masterSel.selectedIndex >= 0) ? masterSel.options[masterSel.selectedIndex]?.text : (curTermDef ? curTermDef.label : newStart);
            showToast(`📅 マスターテーブル: ${selText} に切り替え中...`);

            // ★ クラウドから新タームの全病棟（1f, 2f, 3f, south, st, life）最新データを一括自動取得！
            if (typeof pullStateFromCloud === 'function') {
                try {
                    await pullStateFromCloud(true, false);
                } catch (err) {
                    console.warn('Cloud sync error on term switch:', err);
                }
            }

            // ★ 全フロア統合テーブル・補正設定確認・集計データを新タームの内容で完全再描画！
            if (typeof renderMasterIntegrationView === 'function') {
                renderMasterIntegrationView();
            }
            if (typeof renderOffsetTab === 'function') {
                renderOffsetTab();
            }
            if (typeof renderStatsDashboard === 'function') {
                renderStatsDashboard(lastSolveResult ? lastSolveResult.stats : null);
            }
            if (typeof syncTabBarTermSelect === 'function') {
                syncTabBarTermSelect(newStart);
            }

            showToast(`✅ マスターテーブル: ${selText} に切り替え完了しました`);
        };
    }
    // DOM初期化時に即座に呼び出し
    initMasterTermSelect();
    setTimeout(initMasterTermSelect, 150);

    // ==========================================
    // ★ ver.40.5: 全タブ共通 ターム切替コントロール（案A：タブバー右端に常駐）
    // 1階〜南・ST・生活期・マスターの全テーブルの .tab-container 右端に自動マウントし、
    // 既存の #termSelect / #masterTermSelect と双方向同期する。
    // ==========================================
    function syncTabBarTermSelect(explicitDate) {
        const tabSel = document.getElementById('tabBarTermSelect');
        if (!tabSel) return;
        const primarySel = (isMaster && document.getElementById('masterTermSelect'))
            ? document.getElementById('masterTermSelect')
            : (document.getElementById('termSelect') || document.getElementById('masterTermSelect'));
        const curVal = explicitDate || (primarySel ? primarySel.value : currentWorkingStartDate);
        if (curVal && tabSel.value !== curVal) {
            tabSel.value = curVal;
        }
        const prevBtn = document.getElementById('tabBarTermPrevBtn');
        const nextBtn = document.getElementById('tabBarTermNextBtn');
        const idx = tabSel.selectedIndex;
        if (prevBtn) prevBtn.disabled = (idx <= 0);
        if (nextBtn) nextBtn.disabled = (idx < 0 || idx >= tabSel.options.length - 1);
    }

    function initTabBarTermController() {
        const tabNav = document.querySelector('.tab-container');
        if (!tabNav) return;
        if (document.getElementById('tabBarTermCtrl')) {
            syncTabBarTermSelect();
            return;
        }

        const ctrl = document.createElement('div');
        ctrl.id = 'tabBarTermCtrl';
        ctrl.className = 'tab-bar-term-ctrl no-print';
        ctrl.innerHTML = `
            <span class="tab-bar-term-icon" title="対象ターム切替">📅</span>
            <button type="button" id="tabBarTermPrevBtn" class="tab-bar-term-btn" title="前のタームへ">◀</button>
            <select id="tabBarTermSelect" class="tab-bar-term-select" title="対象タームを選択"></select>
            <button type="button" id="tabBarTermNextBtn" class="tab-bar-term-btn" title="次のタームへ">▶</button>
        `;
        tabNav.appendChild(ctrl);

        const tabSel = document.getElementById('tabBarTermSelect');
        const prevBtn = document.getElementById('tabBarTermPrevBtn');
        const nextBtn = document.getElementById('tabBarTermNextBtn');

        const populateOptions = () => {
            tabSel.innerHTML = '';
            GLOBAL_TERMS.forEach(t => {
                const opt = document.createElement('option');
                opt.value = t.startDate;
                // タブバー1行に美しく収まる短縮ラベル（例: 2026 第1ターム 4/1〜4/28）
                opt.textContent = String(t.label || t.startDate)
                    .replace(/【(\d{4})年度\s*/, '$1 ')
                    .replace(/】\s*/, ' ')
                    .replace(/\s*\(\d+日間\)/, '')
                    .replace(/\s*〜\s*/, '〜');
                tabSel.appendChild(opt);
            });
            syncTabBarTermSelect();
        };
        populateOptions();

        const triggerTermChange = (newDate) => {
            if (!newDate) return;
            const primarySel = (isMaster && document.getElementById('masterTermSelect'))
                ? document.getElementById('masterTermSelect')
                : (document.getElementById('termSelect') || document.getElementById('masterTermSelect'));
            if (!primarySel) return;
            if (primarySel.value !== newDate) {
                primarySel.value = newDate;
                if (typeof primarySel.onchange === 'function') {
                    primarySel.onchange();
                } else {
                    primarySel.dispatchEvent(new Event('change', { bubbles: true }));
                }
            }
            syncTabBarTermSelect(newDate);
        };

        tabSel.addEventListener('change', () => {
            triggerTermChange(tabSel.value);
        });

        prevBtn.addEventListener('click', () => {
            const idx = tabSel.selectedIndex;
            if (idx > 0) {
                const targetVal = tabSel.options[idx - 1].value;
                tabSel.value = targetVal;
                triggerTermChange(targetVal);
            }
        });

        nextBtn.addEventListener('click', () => {
            const idx = tabSel.selectedIndex;
            if (idx >= 0 && idx < tabSel.options.length - 1) {
                const targetVal = tabSel.options[idx + 1].value;
                tabSel.value = targetVal;
                triggerTermChange(targetVal);
            }
        });
    }
    initTabBarTermController();
    setTimeout(initTabBarTermController, 200);

    // ==========================================
    // ★ ユーザー指示: 統括ファイルのマスターテーブル「情報更新」ボタン
    // 各階（1階・2階・3階・南・生活期・ST）の情報を吸い取られ最新情報に更新！
    // ==========================================
    function initMasterMegaSyncButton() {
        const syncBtn = document.getElementById('masterMegaSyncBtn');
        if (!syncBtn) return;

        syncBtn.onclick = async () => {
            const originalHtml = syncBtn.innerHTML;
            syncBtn.disabled = true;
            syncBtn.style.opacity = '0.75';
            syncBtn.innerHTML = `
                <span style="display:inline-block; animation: spin 1s linear infinite; font-size:1.25rem;">🔄</span>
                <span>各階データを吸い上げ中...</span>
            `;

            try {
                // 1. クラウド/共有フォルダ同期が有効なら最新データを取得
                if (typeof pullStateFromCloud === 'function') {
                    try {
                        await pullStateFromCloud(true, false);
                    } catch (e) {
                        console.warn('Sync notice:', e);
                    }
                }

                // 2. マスター統合テーブルの再計算＆全館再描画
                if (typeof renderMasterIntegrationView === 'function') {
                    renderMasterIntegrationView();
                }

                // 3. ダッシュボードの再描画
                if (typeof renderStatsDashboard === 'function' && lastSolveResult && lastSolveResult.stats) {
                    renderStatsDashboard(lastSolveResult.stats);
                }

                const nowStr = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
                showToast(`✅ 各階の最新データを吸い上げました（更新時刻: ${nowStr}）`);
                
                const badgeText = document.getElementById('autoSaveStatusText');
                if (badgeText) badgeText.textContent = `🟢 最新同期完了 (${nowStr})`;

            } catch (err) {
                console.error('マスター同期エラー:', err);
                showToast(`⚠️ 同期中に一部エラーが発生しました: ${err.message || err}`);
            } finally {
                setTimeout(() => {
                    syncBtn.disabled = false;
                    syncBtn.style.opacity = '1';
                    syncBtn.innerHTML = originalHtml;
                }, 600);
            }
        };
    }

    initMasterMegaSyncButton();
    setTimeout(initMasterMegaSyncButton, 200);

});
