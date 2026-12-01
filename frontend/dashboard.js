import {
    requireDashboardLogin,
    dashboardLogout,
    getCurrentUser,
    getVerifiedToken,
    auth
} from "./auth.js";

import {
    getUserProfile,
    getAssessmentHistory,
    getAssessment,
    updateAssessment,
    deleteAssessment
} from "./database.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";


// ==========================================
// GLOBAL VARIABLES
// ==========================================

const $ = id => document.getElementById(id);

const API = window.location.port === "5500"
    ? "http://127.0.0.1:8001"
    : window.location.origin;

let assessments = [];
let selectedAssessment = null;
let editingAssessment = null;
let riskChart = null;
let dashboardUid = null;
let busy = false;


// ==========================================
// RISK CLASSIFICATION
// ==========================================

function getProbability(record) {

    const value = Number(
        record.prediction?.early_readmission_probability
    );

    return Number.isFinite(value)
        ? Math.max(0, Math.min(100, value))
        : 0;

}


function getRiskLevel(probability) {

    if (probability < 30) {

        return "Low Risk";

    }

    if (probability < 60) {

        return "Moderate Risk";

    }

    return "High Risk";

}


function getRiskColor(probability) {

    if (probability < 30) {

        return "#168653";

    }

    if (probability < 60) {

        return "#d97706";

    }

    return "#dc3545";

}


// ==========================================
// DATE FORMATTING
// ==========================================

function formatDate(timestamp) {

    if (!timestamp) return "--";

    const date = timestamp.toDate
        ? timestamp.toDate()
        : new Date(timestamp);

    if (Number.isNaN(date.getTime())) {

        return "--";

    }

    return date.toLocaleDateString("en-IN", {

        day: "2-digit",

        month: "short",

        year: "numeric"

    });

}


// ==========================================
// CLEAR PRIVATE INFORMATION
// ==========================================

function clearPrivateInformation() {

    $("dashboardContent").hidden = true;

    assessments = [];

    selectedAssessment = null;

    editingAssessment = null;

    $("historyTableBody").replaceChildren();

    $("savedAssessmentDetails").replaceChildren();

    $("assessmentEditFields").replaceChildren();

    if ($("assessmentModal").open) {

        $("assessmentModal").close();

    }

    if (riskChart) {

        riskChart.destroy();

        riskChart = null;

    }

    sessionStorage.removeItem(
        "assessmentResult"
    );

}


// ==========================================
// ACCOUNT PRIVACY
// ==========================================

async function checkAccount() {

    const user = await getCurrentUser();

    if (!user || user.uid !== dashboardUid) {

        clearPrivateInformation();

        window.location.replace(
            "assessment.html"
        );

        return false;

    }

    return true;

}


// ==========================================
// API REQUEST
// ==========================================

async function predictionRequest(
    endpoint,
    features
) {

    if (!await checkAccount()) {

        throw new Error(
            "Authentication session changed."
        );

    }

    const token = await getVerifiedToken();

    if (!await checkAccount()) {

        throw new Error(
            "Authentication session changed."
        );

    }

    const response = await fetch(

        `${API}${endpoint}`,

        {

            method: "POST",

            cache: "no-store",

            headers: {

                "Content-Type": "application/json",

                "Authorization": `Bearer ${token}`

            },

            body: JSON.stringify({
                features
            })

        }

    );

    const data = await response.json()
        .catch(() => ({}));

    if (!await checkAccount()) {

        throw new Error(
            "Authentication session changed."
        );

    }

    if (!response.ok) {

        throw new Error(

            typeof data.detail === "string"

                ? data.detail

                : `Request failed (${response.status})`

        );

    }

    return data;

}


// ==========================================
// PROFILE INFORMATION
// ==========================================

function renderProfile(user, profile) {

    const name = profile.full_name ||
        user.displayName ||
        "Patient";

    $("welcomeName").textContent =
        `Welcome back, ${name}!`;

    $("profileName").textContent =
        name;

    $("profileEmail").textContent =
        profile.email ||
        user.email ||
        "--";

    $("profileMedicalId").textContent =
        profile.medical_id || "--";

    $("profileAge").textContent =
        profile.age ?? "--";

    $("profileGender").textContent =
        profile.gender || "--";

    $("memberSince").textContent =
        formatDate(
            profile.created_at ||
            user.metadata.creationTime
        );

    if (user.photoURL) {

        [
            "profileAvatar",
            "largeProfileAvatar"

        ].forEach(id => {

            const container = $(id);

            const image =
                document.createElement("img");

            image.src = user.photoURL;

            image.alt = "Google profile photo";

            image.referrerPolicy =
                "no-referrer";

            image.addEventListener(

                "error",

                () => {

                    container.textContent = "👤";

                }

            );

            container.replaceChildren(image);

        });

    }

}


// ==========================================
// SUMMARY CARDS
// ==========================================

function renderSummary() {

    $("totalAssessments").textContent =
        assessments.length;

    $("savedReports").textContent =
        assessments.length;

    if (assessments.length === 0) {

        $("latestRisk").textContent = "--";

        $("latestRiskLevel").textContent =
            "No Data";

        $("predictionRiskLevel").textContent =
            "No Assessment Yet";

        $("latestPredictionText").textContent =
            "Complete your first assessment to view your prediction.";

        $("latestRiskLevel").style.color = "";

        $("predictionRiskLevel").style.color = "";

        return;

    }

    const latest = assessments[0];

    const probability =
        getProbability(latest);

    const riskLevel =
        getRiskLevel(probability);

    const color =
        getRiskColor(probability);

    $("latestRisk").textContent =
        probability.toFixed(2) + "%";

    $("latestRiskLevel").textContent =
        riskLevel;

    $("latestRiskLevel").style.color =
        color;

    $("predictionRiskLevel").textContent =
        riskLevel;

    $("predictionRiskLevel").style.color =
        color;

    $("latestPredictionText").textContent =
        latest.prediction?.result ||
        "Assessment saved successfully.";

}


// ==========================================
// RISK HISTORY CHART
// ==========================================

function renderChart() {

    if (riskChart) {

        riskChart.destroy();

        riskChart = null;

    }

    const canvas = $("riskHistoryChart");

    const empty = $("emptyChart");

    if (assessments.length === 0) {

        canvas.hidden = true;

        empty.hidden = false;

        empty.textContent =
            "Your risk history will appear after your first assessment.";

        return;

    }

    if (typeof window.Chart === "undefined") {

        canvas.hidden = true;

        empty.hidden = false;

        empty.textContent =
            "Chart unavailable. Please check your internet connection.";

        return;

    }

    canvas.hidden = false;

    empty.hidden = true;

    const chronological =
        [...assessments].reverse();

    riskChart = new window.Chart(canvas, {

        type: "line",

        data: {

            labels: chronological.map(

                record => formatDate(
                    record.createdAt
                )

            ),

            datasets: [{

                label:
                    "Estimated Readmission Risk",

                data: chronological.map(

                    record => getProbability(record)

                ),

                borderColor: "#087f83",

                backgroundColor:
                    "rgba(8, 127, 131, 0.10)",

                pointBackgroundColor:
                    "#087f83",

                pointBorderColor:
                    "#ffffff",

                pointBorderWidth: 2,

                pointRadius: 5,

                borderWidth: 3,

                tension: 0.35,

                fill: true

            }]

        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            plugins: {

                legend: {

                    display: false

                },

                tooltip: {

                    callbacks: {

                        label: context =>

                            context.parsed.y
                                .toFixed(2) + "%"

                    }

                }

            },

            scales: {

                y: {

                    min: 0,

                    max: 100,

                    ticks: {

                        callback: value =>
                            value + "%"

                    },

                    grid: {

                        color: "#e8eef2"

                    }

                },

                x: {

                    grid: {

                        display: false

                    }

                }

            }

        }

    });

}


// ==========================================
// ASSESSMENT HISTORY TABLE
// ==========================================

function renderHistory() {

    const tableBody =
        $("historyTableBody");

    const filter =
        $("historyFilter").value;

    tableBody.replaceChildren();

    const filtered = assessments.filter(

        record => {

            return filter === "All" ||

                getRiskLevel(
                    getProbability(record)
                ) === filter;

        }

    );

    $("emptyHistory").hidden =
        filtered.length !== 0;

    filtered.forEach(record => {

        const probability =
            getProbability(record);

        const riskLevel =
            getRiskLevel(probability);

        const features =
            record.features || {};

        const row =
            document.createElement("tr");

        const values = [

            formatDate(record.createdAt),

            features.age ?? "--",

            features.gender ?? "--",

            features.time_in_hospital != null

                ? features.time_in_hospital + " days"

                : "--",

            features.num_medications ?? "--",

            probability.toFixed(2) + "%"

        ];

        values.forEach(value => {

            const cell =
                document.createElement("td");

            cell.textContent = value;

            row.appendChild(cell);

        });


        const riskCell =
            document.createElement("td");

        const badge =
            document.createElement("span");

        badge.className =
            "history-risk-badge";

        badge.textContent =
            riskLevel;

        badge.style.color =
            getRiskColor(probability);

        badge.style.backgroundColor =

            probability < 30

                ? "#e5f6ed"

                : probability < 60

                    ? "#fff3dc"

                    : "#fde8e8";

        riskCell.appendChild(badge);

        row.appendChild(riskCell);


        const actionCell =
            document.createElement("td");

        const button =
            document.createElement("button");

        button.className =
            "view-history-button";

        button.textContent =
            "View Details";

        button.addEventListener(

            "click",

            () => {

                showAssessmentDetails(record);

            }

        );

        actionCell.appendChild(button);

        row.appendChild(actionCell);

        tableBody.appendChild(row);

    });

}


// ==========================================
// ACTION STATUS
// ==========================================

function showActionStatus(
    message,
    error = false
) {

    $("assessmentActionStatus").textContent =
        message;

    $("assessmentActionStatus").style.color =
        error ? "#dc3545" : "#087f83";

}


function showEditStatus(
    message,
    error = false
) {

    $("assessmentEditStatus").textContent =
        message;

    $("assessmentEditStatus").style.color =
        error ? "#dc3545" : "#087f83";

}


// ==========================================
// LOCK ACTION BUTTONS
// ==========================================

function setBusy(value) {

    busy = value;

    [

        "openSavedResult",

        "editSavedAssessment",

        "deleteSavedAssessment",

        "saveAssessmentChanges",

        "cancelAssessmentEdit",

        "closeModal"

    ].forEach(id => {

        $(id).disabled = value;

    });

    $("assessmentEditFields")

        .querySelectorAll("input, select")

        .forEach(input => {

            input.disabled = value;

        });

}


// ==========================================
// RESET EDITOR
// ==========================================

function resetEditor() {

    editingAssessment = null;

    $("assessmentEditSection").hidden = true;

    $("assessmentEditFields").replaceChildren();

    showEditStatus("");

}


// ==========================================
// SAVED ASSESSMENT DETAILS
// ==========================================

async function showAssessmentDetails(record) {

    if (busy) return;

    if (!await checkAccount()) return;

    resetEditor();

    showActionStatus("");

    selectedAssessment = record;

    const probability =
        getProbability(record);

    const features =
        record.features || {};

    const container =
        $("savedAssessmentDetails");

    container.replaceChildren();

    const details = {

        "Assessment ID":
            record.id,

        "Medical ID":
            record.medical_id || "--",

        "Assessment Date":
            formatDate(record.createdAt),

        "Last Updated":
            formatDate(record.updatedAt),

        "Age Group":
            features.age ?? "--",

        "Gender":
            features.gender ?? "--",

        "Hospital Stay":
            features.time_in_hospital ?? "--",

        "Number of Medications":
            features.num_medications ?? "--",

        "Inpatient Visits":
            features.number_inpatient ?? "--",

        "Emergency Visits":
            features.number_emergency ?? "--",

        "Outpatient Visits":
            features.number_outpatient ?? "--",

        "Estimated Risk":
            probability.toFixed(2) + "%",

        "Risk Level":
            getRiskLevel(probability),

        "Model":
            "Tuned Random Forest",

        "Storage":
            "MySQL"

    };

    Object.entries(details).forEach(

        ([label, value]) => {

            const row =
                document.createElement("div");

            row.className =
                "saved-detail-row";

            const name =
                document.createElement("strong");

            name.textContent = label;

            const content =
                document.createElement("span");

            content.textContent = value;

            row.append(name, content);

            container.appendChild(row);

        }

    );

    if (!$("assessmentModal").open) {

        $("assessmentModal").showModal();

    }

}


// ==========================================
// OPEN FULL RESULT
// ==========================================

$("openSavedResult").addEventListener(

    "click",

    async () => {

        if (busy || !selectedAssessment) return;

        if (!await checkAccount()) return;

        const assessmentId =
            selectedAssessment.id;

        setBusy(true);

        showActionStatus(
            "Loading full assessment result..."
        );

        try {

            const record = await getAssessment(
                assessmentId
            );

            if (!await checkAccount()) return;

            const features = record.features;

            // Recalculate prediction because the
            // current MySQL schema stores risk
            // probability but not prediction class.

            const prediction =
                await predictionRequest(

                    "/predict",

                    features

                );

            let explanation = null;

            showActionStatus(
                "Generating SHAP explanation..."
            );

            try {

                explanation =
                    await predictionRequest(

                        "/explain",

                        features

                    );

            } catch (error) {

                console.error(
                    "SHAP explanation unavailable:",
                    error
                );

            }

            if (!await checkAccount()) return;

            sessionStorage.setItem(

                "assessmentResult",

                JSON.stringify({

                    ownerUid: dashboardUid,

                    assessmentId: record.id,

                    historySaved: true,

                    prediction,

                    explanation,

                    features

                })

            );

            window.location.href =
                "result.html";

        } catch (error) {

            showActionStatus(
                error.message,
                true
            );

        } finally {

            setBusy(false);

        }

    }

);


// ==========================================
// EDITABLE MODEL FEATURES
// ==========================================

const editableFields = [

    {

        key: "age",

        label: "Age Group",

        options: [

            "[0-10)",

            "[10-20)",

            "[20-30)",

            "[30-40)",

            "[40-50)",

            "[50-60)",

            "[60-70)",

            "[70-80)",

            "[80-90)",

            "[90-100)"

        ]

    },

    {

        key: "gender",

        label: "Gender",

        options: [

            "Male",

            "Female"

        ]

    },

    {

        key: "time_in_hospital",

        label: "Hospital Stay (Days)",

        min: 1,

        max: 14

    },

    {

        key: "num_medications",

        label: "Number of Medications",

        min: 1,

        max: 81

    },

    {

        key: "number_inpatient",

        label: "Previous Inpatient Visits",

        min: 0

    },

    {

        key: "number_emergency",

        label: "Previous Emergency Visits",

        min: 0

    },

    {

        key: "number_outpatient",

        label: "Previous Outpatient Visits",

        min: 0

    }

];


// ==========================================
// OPEN ASSESSMENT EDITOR
// ==========================================

$("editSavedAssessment").addEventListener(

    "click",

    async () => {

        if (busy || !selectedAssessment) return;

        if (!await checkAccount()) return;

        const assessmentId =
            selectedAssessment.id;

        resetEditor();

        $("assessmentEditSection").hidden =
            false;

        setBusy(true);

        showEditStatus(
            "Loading assessment..."
        );

        try {

            const record =
                await getAssessment(assessmentId);

            if (!await checkAccount()) return;

            editingAssessment = record;

            const container =
                $("assessmentEditFields");

            container.replaceChildren();

            editableFields.forEach(field => {

                const wrapper =
                    document.createElement("div");

                wrapper.className =
                    "edit-field";

                const label =
                    document.createElement("label");

                label.textContent =
                    field.label;

                let input;

                const currentValue =
                    record.features[field.key];

                if (field.options) {

                    input =
                        document.createElement("select");

                    const options = [
                        ...field.options
                    ];

                    if (

                        currentValue != null &&

                        !options.includes(currentValue)

                    ) {

                        options.push(currentValue);

                    }

                    options.forEach(value => {

                        const option =
                            document.createElement("option");

                        option.value = value;

                        option.textContent = value;

                        input.appendChild(option);

                    });

                } else {

                    input =
                        document.createElement("input");

                    input.type = "number";

                    input.min = field.min ?? 0;

                    input.step = "1";

                    if (field.max !== undefined) {

                        input.max = field.max;

                    }

                }

                input.id = `edit_${field.key}`;

                input.value =
                    currentValue ?? "";

                input.required = true;

                label.htmlFor = input.id;

                wrapper.append(label, input);

                container.appendChild(wrapper);

            });

            showEditStatus("");

            $("assessmentEditSection").scrollIntoView({

                behavior: "smooth"

            });

        } catch (error) {

            showEditStatus(
                error.message,
                true
            );

        } finally {

            setBusy(false);

        }

    }

);


// ==========================================
// UPDATE ASSESSMENT AND RECALCULATE
// ==========================================

$("assessmentEditForm").addEventListener(

    "submit",

    async event => {

        event.preventDefault();

        if (busy || !editingAssessment) return;

        if (!await checkAccount()) return;

        const assessmentId =
            editingAssessment.id;

        // Preserve the remaining model features.

        const updatedFeatures = {

            ...editingAssessment.features

        };

        for (const field of editableFields) {

            const input =
                $(`edit_${field.key}`);

            updatedFeatures[field.key] =

                field.options

                    ? input.value

                    : Number(input.value);

        }

        if (Object.keys(updatedFeatures).length !== 47) {

            showEditStatus(

                "Model feature count does not match.",

                true

            );

            return;

        }

        setBusy(true);

        showEditStatus(
            "Saving changes and recalculating risk..."
        );

        let saved = false;

        try {

            const result =
                await updateAssessment(

                    assessmentId,

                    updatedFeatures

                );

            saved = true;

            if (!await checkAccount()) return;

            sessionStorage.removeItem(
                "assessmentResult"
            );

            $("assessmentModal").close();

            selectedAssessment = null;

            resetEditor();

            await loadHistory();

            if (!await checkAccount()) return;

            alert(

                "Assessment updated successfully!\n\n" +

                "Updated Risk: " +

                Number(result.risk_probability)
                    .toFixed(2) +

                "%\n" +

                "Risk Level: " +

                result.risk_level

            );

        } catch (error) {

            if (saved) {

                alert(

                    "Assessment was saved, but the dashboard " +

                    "could not refresh. Reload the page."

                );

            } else {

                showEditStatus(

                    error.message,

                    true

                );

            }

        } finally {

            setBusy(false);

        }

    }

);


// ==========================================
// CANCEL EDIT
// ==========================================

$("cancelAssessmentEdit").addEventListener(

    "click",

    () => {

        if (!busy) {

            resetEditor();

        }

    }

);


// ==========================================
// DELETE PERSONAL ASSESSMENT
// ==========================================

$("deleteSavedAssessment").addEventListener(

    "click",

    async () => {

        if (busy || !selectedAssessment) return;

        if (!await checkAccount()) return;

        const assessmentId =
            selectedAssessment.id;

        const confirmed = window.confirm(

            "Delete this assessment permanently?\n\n" +

            "This action cannot be undone."

        );

        if (!confirmed) return;

        setBusy(true);

        showActionStatus(
            "Deleting assessment..."
        );

        let deleted = false;

        try {

            await deleteAssessment(
                assessmentId
            );

            deleted = true;

            if (!await checkAccount()) return;

            sessionStorage.removeItem(
                "assessmentResult"
            );

            $("assessmentModal").close();

            selectedAssessment = null;

            resetEditor();

            await loadHistory();

            if (!await checkAccount()) return;

            alert(
                "Assessment deleted successfully."
            );

        } catch (error) {

            if (deleted) {

                alert(

                    "Assessment was deleted, but the dashboard " +

                    "could not refresh. Reload the page."

                );

            } else {

                showActionStatus(

                    error.message,

                    true

                );

            }

        } finally {

            setBusy(false);

        }

    }

);


// ==========================================
// CLOSE DETAILS POPUP
// ==========================================

$("closeModal").addEventListener(

    "click",

    () => {

        if (busy) return;

        $("assessmentModal").close();

    }

);


$("assessmentModal").addEventListener(

    "cancel",

    event => {

        if (busy) {

            event.preventDefault();

        }

    }

);


$("assessmentModal").addEventListener(

    "close",

    () => {

        selectedAssessment = null;

        resetEditor();

        showActionStatus("");

    }

);


// ==========================================
// FILTER HISTORY
// ==========================================

$("historyFilter").addEventListener(

    "change",

    renderHistory

);


// ==========================================
// LOAD MYSQL ASSESSMENT HISTORY
// ==========================================

async function loadHistory() {

    const records =
        await getAssessmentHistory();

    if (!await checkAccount()) return;

    assessments = records;

    renderSummary();

    renderChart();

    renderHistory();

}


// ==========================================
// SIGN OUT
// ==========================================

$("dashboardLogout").addEventListener(

    "click",

    async () => {

        if (busy) return;

        $("dashboardContent").hidden = true;

        try {

            await dashboardLogout();

        } catch (error) {

            console.error(error);

            if (await checkAccount()) {

                $("dashboardContent").hidden =
                    false;

                alert(
                    "Sign out failed. Please try again."
                );

            }

        }

    }

);


// ==========================================
// INITIALIZE PERSONAL DASHBOARD
// ==========================================

async function initializeDashboard() {

    try {

        const user =
            await requireDashboardLogin();

        if (!user) return;

        dashboardUid = user.uid;

        onAuthStateChanged(

            auth,

            currentUser => {

                if (currentUser?.uid !== dashboardUid) {

                    clearPrivateInformation();

                    window.location.replace(

                        "assessment.html"

                    );

                }

            }

        );

        const profile =
            await getUserProfile();

        if (!await checkAccount()) return;

        renderProfile(user, profile);

        await loadHistory();

        if (!await checkAccount()) return;

        $("dashboardLoading").hidden =
            true;

        $("dashboardContent").hidden =
            false;

        if (riskChart) {

            riskChart.resize();

        }

    } catch (error) {

        console.error(
            "Dashboard error:",
            error
        );

        $("dashboardLoading").hidden =
            true;

        $("dashboardContent").hidden =
            true;

        $("dashboardError").hidden =
            false;

        $("dashboardErrorMessage").textContent =

            error.message ||

            "Unable to load your personal dashboard.";

    }

}


// ==========================================
// START DASHBOARD
// ==========================================

initializeDashboard();