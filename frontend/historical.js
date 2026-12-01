import {
    auth,
    initializeOTP,
    getCurrentUser,
    getVerifiedToken
} from "./auth.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";


const API = window.location.port === "5500"
    ? "http://127.0.0.1:8001"
    : window.location.origin;

const $ = id => document.getElementById(id);

let selectedMedicalId = null;
let sessionVersion = 0;
let busy = false;


// ==========================================
// STATUS MESSAGE
// ==========================================

function showStatus(message, error = false) {

    $("historicalStatus").textContent = message;

    $("historicalStatus").style.color = error
        ? "#dc3545"
        : "#087f83";
}


// ==========================================
// CLEAR PATIENT INFORMATION
// ==========================================

function clearRecords() {

    selectedMedicalId = null;

    $("historicalEncounterSection").hidden = true;

    $("historicalResultSection").hidden = true;

    $("historicalEncounter").replaceChildren();

    [
        "displayMedicalId",
        "totalEncounters",
        "historicalProbability",
        "historicalRiskLevel",
        "historicalPredictionText",
        "resultEncounter",
        "resultAge",
        "resultGender",
        "resultStay"
    ].forEach(id => {

        $(id).textContent = "";

    });
}


// ==========================================
// CONTROL BUTTON STATES
// ==========================================

function setBusy(value) {

    busy = value;

    $("historicalSearchButton").disabled = value;

    $("historicalMedicalId").disabled = value;

    $("historicalEncounter").disabled = value;

    $("historicalPredictButton").disabled =
        value || !selectedMedicalId;
}


// ==========================================
// AUTHENTICATED API REQUEST
// ==========================================

async function apiRequest(endpoint, method = "GET") {

    const user = await getCurrentUser();

    if (!user) {

        throw new Error("Please sign in with Google.");

    }

    const ownerUid = user.uid;

    const version = sessionVersion;

    const token = await getVerifiedToken();

    if (
        version !== sessionVersion ||
        auth.currentUser?.uid !== ownerUid
    ) {

        throw new Error("Authentication session changed.");

    }

    const response = await fetch(`${API}${endpoint}`, {

        method,

        cache: "no-store",

        headers: {

            "Authorization": `Bearer ${token}`

        }

    });

    const data = await response.json().catch(() => ({}));

    if (
        version !== sessionVersion ||
        auth.currentUser?.uid !== ownerUid
    ) {

        throw new Error("Authentication session changed.");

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
// GOOGLE AUTHENTICATION
// ==========================================

initializeOTP();

onAuthStateChanged(auth, async () => {

    const version = ++sessionVersion;

    clearRecords();

    setBusy(false);

    $("historicalMedicalId").value = "";

    $("historicalSearchSection").hidden = true;

    showStatus("");

    try {

        const user = await getCurrentUser();

        if (version !== sessionVersion) return;

        $("historicalSearchSection").hidden = !user;

    } catch {

        if (version !== sessionVersion) return;

        $("historicalSearchSection").hidden = true;

    }

});


// ==========================================
// SEARCH MEDICAL ID
// ==========================================

$("historicalSearchForm").addEventListener(

    "submit",

    async event => {

        event.preventDefault();

        if (busy) return;

        const version = sessionVersion;

        clearRecords();

        const medicalId =
            $("historicalMedicalId").value.trim();

        if (!/^[0-9]{1,30}$/.test(medicalId)) {

            showStatus(
                "Enter a valid historical Medical ID.",
                true
            );

            return;

        }

        setBusy(true);

        showStatus("Searching MySQL database...");

        try {

            const data = await apiRequest(

                `/historical/patients/${encodeURIComponent(medicalId)}`

            );

            if (version !== sessionVersion) return;

            selectedMedicalId = data.medical_id;

            $("displayMedicalId").textContent =
                data.medical_id;

            $("totalEncounters").textContent =
                data.total_encounters;

            const select = $("historicalEncounter");

            select.replaceChildren();

            data.encounters.forEach(record => {

                const option =
                    document.createElement("option");

                option.value = record.encounter_id;

                option.textContent =
                    `Encounter ${record.encounter_id}` +
                    ` | Age ${record.age}` +
                    ` | ${record.time_in_hospital} days`;

                select.appendChild(option);

            });

            $("historicalEncounterSection").hidden = false;

            showStatus(
                "Authorized historical records retrieved."
            );

        } catch (error) {

            if (version !== sessionVersion) return;

            showStatus(error.message, true);

        } finally {

            if (version === sessionVersion) {

                setBusy(false);

            }

        }

    }

);


// ==========================================
// CLEAR OLD RESULT WHEN INPUT CHANGES
// ==========================================

$("historicalMedicalId").addEventListener(

    "input",

    () => {

        clearRecords();

        showStatus("");

        setBusy(false);

    }

);

$("historicalEncounter").addEventListener(

    "change",

    () => {

        $("historicalResultSection").hidden = true;

    }

);


// ==========================================
// HISTORICAL PREDICTION
// ==========================================

$("historicalPredictButton").addEventListener(

    "click",

    async () => {

        if (busy || !selectedMedicalId) return;

        const version = sessionVersion;

        const encounterId =
            $("historicalEncounter").value;

        if (!encounterId) {

            showStatus("Select an encounter.", true);

            return;

        }

        setBusy(true);

        $("historicalResultSection").hidden = true;

        showStatus("Calculating readmission risk...");

        try {

            const data = await apiRequest(

                `/historical/predict/` +
                `${encodeURIComponent(selectedMedicalId)}/` +
                `${encodeURIComponent(encounterId)}`,

                "POST"

            );

            if (version !== sessionVersion) return;

            const probability = Number(
                data.early_readmission_probability
            );

            if (
                !Number.isFinite(probability) ||
                probability < 0 ||
                probability > 100
            ) {

                throw new Error("Invalid prediction result.");

            }

            const riskLevel = data.risk_level;

            const color = riskLevel === "Low"
                ? "#168653"
                : riskLevel === "Moderate"
                    ? "#e99b19"
                    : "#dc3545";

            $("historicalProbability").textContent =
                `${probability.toFixed(2)}%`;

            $("historicalProbability").style.color =
                color;

            $("historicalRiskLevel").textContent =
                `${riskLevel} Risk`;

            $("historicalRiskLevel").style.color =
                color;

            $("historicalGauge").style.background =
                `conic-gradient(
                    ${color} ${probability}%,
                    #e2e8f0 ${probability}%
                )`;

            $("historicalPredictionText").textContent =
                data.prediction === 1
                    ? "Early readmission predicted"
                    : "Early readmission not predicted";

            $("resultEncounter").textContent =
                data.encounter_id;

            $("resultAge").textContent =
                data.age;

            $("resultGender").textContent =
                data.gender;

            $("resultStay").textContent =
                `${data.time_in_hospital} days`;

            $("historicalResultSection").hidden = false;

            showStatus("Historical prediction completed.");

            $("historicalResultSection").scrollIntoView({

                behavior: "smooth"

            });

        } catch (error) {

            if (version !== sessionVersion) return;

            showStatus(error.message, true);

        } finally {

            if (version === sessionVersion) {

                setBusy(false);

            }

        }

    }

);