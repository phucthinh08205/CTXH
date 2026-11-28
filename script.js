
"use strict";

// =============================================
// 1. CONFIGURATION
// =============================================

const RESULT_PATH = "res/result.json";
const LEGACY_DATA_PATH = "res/formatted_data.json";

let database = null;
let databaseRequest = null;
let currentMatchResults = [];
let isAscendingOrder = true;
let isLoading = false;


// =============================================
// 2. DOM ELEMENTS
// =============================================

const elements = {
    form: document.getElementById("searchForm"),

    mssv: document.getElementById("mssvInput"),
    name: document.getElementById("nameInput"),
    className: document.getElementById("classInput"),

    searchBtn: document.getElementById("searchBtn"),
    clearBtn: document.getElementById("clearBtn"),

    alertBox: document.getElementById("alertBox"),
    resultSection: document.getElementById("resultSection"),

    resultBody: document.getElementById("resultBody"),

    studentName: document.getElementById("studentName"),
    studentMssv: document.getElementById("studentMssv"),
    studentClass: document.getElementById("studentClass"),
    studentAvatar: document.getElementById("studentAvatar"),

    totalDays: document.getElementById("totalDays"),
    totalActivities: document.getElementById("totalActivities"),
    totalDates: document.getElementById("totalDates"),

    resultCount: document.getElementById("resultCount"),
    resultDescription: document.getElementById("resultDescription"),

    tableFooterText: document.getElementById("tableFooterText"),
    sortDateBtn: document.getElementById("sortDateBtn")
};


// =============================================
// 3. SECURITY - ESCAPE HTML
// =============================================

function esc(value) {
    if (value === null || value === undefined) {
        return "";
    }

    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}


// =============================================
// 4. ALERT SYSTEM
// =============================================

function showAlert(message, type = "error") {

    if (!elements.alertBox) return;

    elements.alertBox.textContent = message;

    elements.alertBox.className =
        type === "success"
            ? "alert alert-success"
            : "alert alert-error";

    elements.alertBox.hidden = false;
}


function clearAlert() {

    if (!elements.alertBox) return;

    elements.alertBox.textContent = "";
    elements.alertBox.className = "alert";
    elements.alertBox.hidden = true;
}


// =============================================
// 5. LOADING BUTTON
// =============================================

function setLoading(status) {

    isLoading = status;

    if (!elements.searchBtn) return;

    const text = elements.searchBtn.querySelector(".btn-text");

    elements.searchBtn.disabled = status;

    if (text) {
        text.textContent = status
            ? "Đang tra cứu..."
            : "Tra cứu ngay";
    }
}


// =============================================
// 6. LOAD JSON DATA
// =============================================

function readResultV2(data) {
    if (data?.schema_version !== 2 ||
        !Array.isArray(data.files) || !Array.isArray(data.students)) {
        throw new Error("result.json phải có schema_version 2, files và students.");
    }

    const files = new Map();
    for (const file of data.files) {
        if (typeof file?.file_id !== "string" || !file.file_id || files.has(file.file_id)) {
            throw new Error("result.json có file_id thiếu hoặc trùng.");
        }
        files.set(file.file_id, file);
    }

    return data.students.map(student => {
        const file = files.get(student?.file_id);
        if (!file) {
            throw new Error("result.json có bản ghi sinh viên thiếu PDF tương ứng.");
        }
        return { ...student, file };
    });
}

function readLegacyData(data) {
    if (!Array.isArray(data) || data.some(item => !item || typeof item !== "object")) {
        throw new Error("formatted_data.json phải là danh sách bản ghi.");
    }
    return data;
}

async function loadDatabase() {
    const failures = [];
    for (const [path, readData] of [
        [RESULT_PATH, readResultV2],
        [LEGACY_DATA_PATH, readLegacyData]
    ]) {
        try {
            const response = await fetch(path, { cache: "no-store" });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            database = readData(await response.json());
            return true;
        } catch (error) {
            failures.push({ path, error });
        }
    }

    console.error("Database Error:", failures);
    showAlert(window.location.protocol === "file:"
        ? "Không đọc được JSON trong thư mục res. Trình duyệt có thể đang chặn truy cập file cục bộ."
        : `Không đọc được ${RESULT_PATH} hoặc ${LEGACY_DATA_PATH}. Kiểm tra hai file trong thư mục res.`);
    return false;
}


function ensureDatabaseLoaded() {
    if (database !== null) return Promise.resolve(true);
    if (!databaseRequest) {
        databaseRequest = loadDatabase().finally(() => {
            databaseRequest = null;
        });
    }
    return databaseRequest;
}


// =============================================
// 7. NGÀY THỰC HIỆN
// =============================================

function parseSingleDate(value) {
    const text = typeof value === "string" ? value.trim() : "";
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const legacy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!iso && !legacy) return null;

    const [year, month, day] = (iso ? iso.slice(1) : legacy.slice(1).reverse()).map(Number);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    if (year < 1 || date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
        return null;
    }

    return {
        year: String(year).padStart(4, "0"),
        month: String(month).padStart(2, "0"),
        day: String(day).padStart(2, "0"),
        sortKey: year * 10000 + month * 100 + day
    };
}

function formatBoundary(date, precision, partial) {
    if (!date) {
        if (!partial?.thang) return "";
        const month = String(partial.thang).padStart(2, "0");
        if (partial.ngay == null) return `Tháng ${month}`;
        return `${String(partial.ngay).padStart(2, "0")}/${month}`;
    }
    if (precision === "year") return `Năm ${date.year}`;
    if (precision === "month") return `Tháng ${date.month}/${date.year}`;
    return `${date.day}/${date.month}/${date.year}`;
}

function getStructuredTime(file) {
    const time = file.thoi_gian;
    const dates = [];
    const keys = [];

    for (const period of time?.khoang || []) {
        const start = parseSingleDate(period.ngay_bat_dau);
        const end = parseSingleDate(period.ngay_ket_thuc);
        const startPrecision = period.do_chinh_xac_bat_dau;
        const endPrecision = period.do_chinh_xac_ket_thuc;
        const startText = formatBoundary(start, startPrecision, period.bat_dau_mot_phan);
        const endText = formatBoundary(end, endPrecision, period.ket_thuc_mot_phan);

        if (startText && endText && startText !== endText) {
            dates.push(`${startText} – ${endText}`);
        } else if (startText || endText) {
            dates.push(startText || endText);
        }
        if (start && end) {
            keys.push(`${start.sortKey}/${end.sortKey}/${startPrecision}/${endPrecision}`);
        }
    }

    const sourceLabels = { pdf: "Nội dung PDF", filename: "Tên PDF" };
    const source = sourceLabels[file.nguon_ngay_thuc_hien];
    const details = [];
    if (time?.nguon_khac_nhau) {
        details.push("Hai nguồn cho thời gian khác nhau.");
        for (const [key, label] of Object.entries(sourceLabels)) {
            const raw = time.nguon_du_lieu?.[key]?.thoi_gian_goc;
            if (raw) details.push(`${label}: ${raw}`);
        }
        if (source) details.push(`Đang hiển thị theo ${source.toLowerCase()}.`);
    } else if (time?.van_ban_goc) {
        details.push(source ? `${source}: ${time.van_ban_goc}` : time.van_ban_goc);
    }

    return {
        dates: dates.length ? dates : [time?.hien_thi || "Chưa xác định"],
        sortKey: parseSingleDate(time?.ngay_bat_dau)?.sortKey ?? null,
        keys,
        note: [
            time?.trang_thai === "partial" ? "Thiếu năm" : "",
            time?.nguon_khac_nhau ? "Ngày cần đối chiếu" : ""
        ].filter(Boolean).join(" · "),
        details: details.join("\n")
    };
}

function getLegacyTime(item) {
    const text = String(item.ngay_thuc_hien || "").trim();
    const display = !text || /^(?:CTXH|N\/A)/i.test(text) ? "Chưa xác định" : text;
    const periods = display.split(/\s*,\s*/).map(part => {
        const [first, last = first] = part.split(/\s+[-–—]\s+/);
        return [parseSingleDate(first), parseSingleDate(last)];
    });
    const complete = periods.filter(([start, end]) => start && end);
    let sortKey = parseSingleDate(item.ngay_bat_dau)?.sortKey ?? null;
    if (sortKey === null && complete.length === periods.length && complete.length) {
        sortKey = Math.min(...complete.map(([start]) => start.sortKey));
    }

    const precision = item.do_chinh_xac || "day";
    return {
        dates: [display],
        sortKey,
        keys: complete.map(([start, end]) => `${start.sortKey}/${end.sortKey}/${precision}/${precision}`),
        note: "",
        details: item.thoi_gian_goc || ""
    };
}


// =============================================
// 9. UPDATE SORT BUTTON
// =============================================

function updateSortButtonLabel() {

    if (!elements.sortDateBtn) return;

    if (isAscendingOrder) {

        elements.sortDateBtn.innerHTML =
            "<span>↑</span> Cũ nhất trước";

    } else {

        elements.sortDateBtn.innerHTML =
            "<span>↓</span> Mới nhất trước";
    }
}


// =============================================
// 10. SEARCH DATA
// =============================================

async function processData() {

    if (isLoading) return;

    clearAlert();

    const mssvVal = elements.mssv.value
        .trim()
        .toUpperCase();

    const nameVal = elements.name.value
        .trim()
        .toLowerCase();

    const classVal = elements.className.value
        .trim()
        .toUpperCase();

    // Kiểm tra MSSV
    if (!mssvVal) {

        showAlert(
            "Vui lòng nhập Mã số sinh viên (MSSV)!"
        );

        elements.mssv.focus();
        return;
    }

    setLoading(true);

    try {

        if (!await ensureDatabaseLoaded()) return;

        // Lọc dữ liệu
        const filteredData = database.filter(item => {

            const itemMSSV = String(
                item.mssv || ""
            ).trim().toUpperCase();

            const itemName = String(
                item.ho_ten || ""
            ).trim().toLowerCase();

            const itemClass = String(
                item.ma_lop || ""
            ).trim().toUpperCase();

            // MSSV bắt buộc
            if (itemMSSV !== mssvVal) {
                return false;
            }

            // Tên không bắt buộc
            if (
                nameVal &&
                !itemName.includes(nameVal)
            ) {
                return false;
            }

            // Lớp không bắt buộc
            if (
                classVal &&
                itemClass !== classVal
            ) {
                return false;
            }

            return true;
        });

        // Không tìm thấy dữ liệu
        if (filteredData.length === 0) {

            elements.resultSection.hidden = true;

            showAlert(
                "Không tìm thấy hoạt động phù hợp với MSSV: " +
                mssvVal
            );

            return;
        }

        // Chuẩn hóa dữ liệu
        currentMatchResults = filteredData.map(item => {
            const file = item.file;
            const rawDays = item.so_ngay_cong == null || item.so_ngay_cong === ""
                ? null : Number(item.so_ngay_cong);

            return {
                mssv: item.mssv || "N/A",
                name: item.ho_ten || "Chưa rõ họ tên",
                studentClass: item.ma_lop || "N/A",
                activity: (file || item).ten_hoat_dong || "Tham gia hoạt động CTXH",
                time: file ? getStructuredTime(file) : getLegacyTime(item),
                days: Number.isFinite(rawDays) ? rawDays : null,
                sourceFile: file ? file.ten_file : item.ten_file_nguon
            };
        });

        // Mặc định: Cũ nhất trước
        isAscendingOrder = true;

        sortResults();

        updateSortButtonLabel();

        renderResults();

        elements.resultSection.hidden = false;

        // Cuộn đến kết quả
        elements.resultSection.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    } catch (error) {

        console.error("Search Error:", error);

        showAlert(
            "Đã xảy ra lỗi trong quá trình tra cứu dữ liệu."
        );

    } finally {

        setLoading(false);
    }
}


// =============================================
// 11. SORT RESULTS
// =============================================

function sortResults() {

    currentMatchResults.sort((a, b) => {
        const first = a.time.sortKey;
        const second = b.time.sortKey;
        if (first === second) return 0;
        if (first === null) return 1;
        if (second === null) return -1;
        return isAscendingOrder ? first - second : second - first;
    });
}


// =============================================
// 12. RENDER STUDENT INFORMATION
// =============================================

function renderStudentInfo() {

    if (currentMatchResults.length === 0) return;

    const student = currentMatchResults[0];

    elements.studentName.textContent = student.name;

    elements.studentMssv.textContent =
        "MSSV: " + student.mssv;

    elements.studentClass.textContent =
        "Lớp: " + student.studentClass;

    // Tạo chữ viết tắt từ tên
    const initials = student.name
        .trim()
        .split(/\s+/)
        .slice(-2)
        .map(word => word.charAt(0))
        .join("")
        .toUpperCase();

    elements.studentAvatar.textContent =
        initials || "SV";
}


// =============================================
// 13. RENDER STATISTICS
// =============================================

function renderStatistics() {

    // Tổng ngày công
    const sumDays = currentMatchResults.reduce(
        (sum, item) => sum + (item.days ?? 0),
        0
    );

    const uniqueDates = new Set(
        currentMatchResults.flatMap(item => item.time.keys)
    );

    elements.totalDays.textContent =
        (Math.round(sumDays * 100) / 100)
            .toLocaleString("vi-VN");

    elements.totalActivities.textContent =
        currentMatchResults.length.toLocaleString("vi-VN");

    elements.totalDates.textContent =
        uniqueDates.size.toLocaleString("vi-VN");
}


// =============================================
// 14. RENDER TABLE
// =============================================

function renderTableData() {

    const tbody = elements.resultBody;

    if (!tbody) return;

    tbody.replaceChildren();

    currentMatchResults.forEach((item, index) => {

        const row = document.createElement("tr");

        const dates = item.time.dates
            .map(date => `<span class="date-period">${esc(date)}</span>`)
            .join("");
        const note = item.time.note
            ? `<small class="date-note">${esc(item.time.note)}</small>`
            : "";
        const days = item.days === null
            ? "—"
            : `+${item.days.toLocaleString("vi-VN")}`;

        // Tạo nội dung bảng
        row.innerHTML = `
            <td>${index + 1}</td>

            <td class="cell-mssv">
                ${esc(item.mssv)}
            </td>

            <td class="cell-name">
                ${esc(item.name)}
            </td>

            <td class="cell-class">
                ${esc(item.studentClass)}
            </td>

            <td class="activity-name cell-activity"
                title="${esc(item.sourceFile || "")}">
                ${esc(item.activity)}
            </td>

            <td class="date-value"
                title="${esc(item.time.details)}">
                ${dates}${note}
            </td>

            <td class="days-value">
                ${days}
            </td>
        `;

        tbody.appendChild(row);
    });

    if (elements.tableFooterText) {
        elements.tableFooterText.textContent =
            `Đang hiển thị ${currentMatchResults.length} hoạt động`;
    }
}


// =============================================
// 15. RENDER COMPLETE RESULTS
// =============================================

function renderResults() {

    if (currentMatchResults.length === 0) return;

    const student = currentMatchResults[0];

    renderStudentInfo();

    renderStatistics();

    renderTableData();

    // Tiêu đề kết quả
    elements.resultCount.textContent =
        `${currentMatchResults.length} hoạt động`;

    elements.resultDescription.textContent =
        `Tìm thấy ${currentMatchResults.length} hoạt động của sinh viên ${student.name}.`;
}


// =============================================
// 16. TOGGLE SORT
// =============================================

function toggleSortByDate() {

    if (currentMatchResults.length === 0) return;

    isAscendingOrder = !isAscendingOrder;

    sortResults();

    updateSortButtonLabel();

    renderTableData();
}


// =============================================
// 17. CLEAR FORM
// =============================================

function clearForm() {

    if (elements.form) {
        elements.form.reset();
    }

    currentMatchResults = [];

    if (elements.resultBody) {
        elements.resultBody.replaceChildren();
    }

    if (elements.resultSection) {
        elements.resultSection.hidden = true;
    }

    clearAlert();

    isAscendingOrder = true;

    updateSortButtonLabel();

    if (elements.mssv) {
        elements.mssv.focus();
    }
}


// =============================================
// 18. EVENT LISTENERS
// =============================================

// Nút tra cứu thông qua form
if (elements.form) {

    elements.form.addEventListener(
        "submit",
        function(event) {

            event.preventDefault();

            processData();
        }
    );
}


// Nút xóa
if (elements.clearBtn) {

    elements.clearBtn.addEventListener(
        "click",
        clearForm
    );
}


// Nút sắp xếp
if (elements.sortDateBtn) {

    elements.sortDateBtn.addEventListener(
        "click",
        toggleSortByDate
    );
}


// =============================================
// 19. INITIALIZATION
// =============================================

updateSortButtonLabel();
void ensureDatabaseLoaded();
