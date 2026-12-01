
const API = window.location.port === "5500"
    ? "http://127.0.0.1:8001"
    : window.location.origin;

const $ = id => document.getElementById(id);

let selectedMedicalId = null;
let busy = false;


// ==========================================
// STATUS MESSAGES
// ==========================================

function showStatus(message, error = false) {

    $("historicalStatus").textContent = message;

    $("historicalStatus").style.color = error
        ? "#dc3545"
        : "#087f83";
}


function showPredictionStatus(message, error = false) {

    $("predictionStatus").textContent = message;

    $("predictionStatus").style.color = error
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
        "resultMedicalId",
        "resultEncounter",
        "resultAge",
        "resultGender",
        "resultStay",
        "resultModel",
        "resultDisclaimer"
    ].forEach(id => {

        $(id).textContent = "";

    });

    $("historicalGauge").style.background =
        "#e2e8f0";

    showPredictionStatus("");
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
        value ||
        !selectedMedicalId ||
        !$("historicalEncounter").value;

    $("searchAnotherPatient").disabled = value;

    document.querySelectorAll(".demo-id-button")
        .forEach(button => {

            button.disabled = value;

        });
}


// ==========================================
// ACADEMIC DEMO API REQUEST
// ==========================================

async function apiRequest(endpoint, method = "GET") {

    const controller = new AbortController();

    const timeout = setTimeout(() => {

        controller.abort();

    }, 120000);

    try {

        const response = await fetch(
            `${API}${endpoint}`,
            {
                method,
                cache: "no-store",
                signal: controller.signal,
                headers: {
                    "Accept": "application/json"
                }
            }
        );

        const data = await response.json()
            .catch(() => null);

        if (!response.ok) {

            throw new Error(

                typeof data?.detail === "string"
                    ? data.detail
                    : `Request failed (${response.status})`

            );

        }

        if (!data) {

            throw new Error(
                "Invalid response from the server."
            );

        }

        return data;

    } catch (error) {

        if (error.name === "AbortError") {

            throw new Error(
                "The server took too long to respond. " +
                "Please try again."
            );

        }

        throw error;

    } finally {

        clearTimeout(timeout);

    }
}


// ==========================================
// LOAD AVAILABLE DEMO MEDICAL IDS
// ==========================================

async function loadDemoPatients() {

    const container = $("demoMedicalIds");

    const status = $("demoListStatus");

    try {

        const data = await apiRequest(
            "/historical/demo/patients"
        );

        if (!Array.isArray(data.medical_ids)) {

            throw new Error(
                "Invalid demonstration patient list."
            );

        }

        container.replaceChildren();

        data.medical_ids.forEach(medicalId => {

            const button =
                document.createElement("button");

            button.type = "button";

            button.className = "demo-id-button";

            button.textContent = medicalId;

            button.disabled = busy;

            button.addEventListener("click", () => {

                if (busy) return;

                clearRecords();

                $("historicalMedicalId").value =
                    medicalId;

                showStatus("");

                searchPatient();

            });

            container.appendChild(button);

        });

        status.textContent =
            `${data.medical_ids.length} demonstration ` +
            `Medical IDs available.`;

        status.style.color = "#087f83";

    } catch (error) {

        status.textContent =
            "Unable to load demonstration IDs: " +
            error.message;

        status.style.color = "#dc3545";

    }
}


// ==========================================
// SEARCH HISTORICAL MEDICAL ID
// ==========================================

async function searchPatient() {

    if (busy) return;

    clearRecords();

    const medicalId =
        $("historicalMedicalId").value.trim();

    if (!/^[0-9]{1,30}$/.test(medicalId)) {

        showStatus(
            "Enter a valid historical Medical ID.",
            true
        );

        setBusy(false);

        return;

    }

    setBusy(true);

    showStatus(
        "Searching historical cloud database..."
    );

    try {

        const data = await apiRequest(

            `/historical/demo/patients/` +
            encodeURIComponent(medicalId)

        );

        if (
            String(data.medical_id) !== medicalId ||
            !Array.isArray(data.encounters) ||
            data.encounters.length === 0
        ) {

            throw new Error(
                "No valid hospital encounters found."
            );

        }

        selectedMedicalId = String(data.medical_id);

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

            const days = String(
                record.time_in_hospital
            ) === "1" ? "day" : "days";

            option.textContent =
                `Encounter ${record.encounter_id}` +
                ` | Age ${record.age}` +
                ` | ${record.time_in_hospital} ${days}`;

            select.appendChild(option);

        });

        $("historicalEncounterSection").hidden =
            false;

        showStatus(

            `${data.encounters.length} historical ` +
            `hospital encounters retrieved successfully.`

        );

        $("historicalEncounterSection")
            .scrollIntoView({

                behavior: "smooth",
                block: "start"

            });

    } catch (error) {

        clearRecords();

        showStatus(error.message, true);

    } finally {

        setBusy(false);

    }
}


// ==========================================
// SEARCH FORM SUBMISSION
// ==========================================

$("historicalSearchForm").addEventListener(

    "submit",

    event => {

        event.preventDefault();

        searchPatient();

    }

);


// ==========================================
// CLEAR OLD RESULTS WHEN INPUT CHANGES
// ==========================================

$("historicalMedicalId").addEventListener(

    "input",

    () => {

        if (busy) return;

        clearRecords();

        showStatus("");

        setBusy(false);

    }

);


$("historicalEncounter").addEventListener(

    "change",

    () => {

        $("historicalResultSection").hidden = true;

        showPredictionStatus("");

        setBusy(false);

    }

);


// ==========================================
// HISTORICAL RISK PREDICTION
// ==========================================

$("historicalPredictButton").addEventListener(

    "click",

    async () => {

        if (busy || !selectedMedicalId) return;

        const medicalId = selectedMedicalId;

        const encounterId =
            $("historicalEncounter").value;

        if (!encounterId) {

            showPredictionStatus(
                "Select a hospital encounter.",
                true
            );

            return;

        }

        setBusy(true);

        $("historicalResultSection").hidden = true;

        showPredictionStatus(
            "Retrieving medical features and " +
            "calculating readmission risk..."
        );

        try {

            const data = await apiRequest(

                `/historical/demo/predict/` +
                `${encodeURIComponent(medicalId)}/` +
                `${encodeURIComponent(encounterId)}`,

                "POST"

            );

            if (
                String(data.medical_id) !== medicalId ||
                String(data.encounter_id) !== encounterId
            ) {

                throw new Error(
                    "Prediction record does not match " +
                    "the selected encounter."
                );

            }

            const probability =
                data.early_readmission_probability;

            if (
                typeof probability !== "number" ||
                !Number.isFinite(probability) ||
                probability < 0 ||
                probability > 100
            ) {

                throw new Error(
                    "Invalid prediction probability."
                );

            }

            const riskLevel = String(data.risk_level)
                .replace(/\s+Risk$/i, "")
                .trim();

            const riskColors = {

                Low: "#168653",

                Moderate: "#e99b19",

                High: "#dc3545"

            };

            if (
                !Object.prototype.hasOwnProperty.call(
                    riskColors,
                    riskLevel
                )
            ) {

                throw new Error(
                    "Invalid risk classification."
                );

            }

            if (
                data.prediction !== 0 &&
                data.prediction !== 1
            ) {

                throw new Error(
                    "Invalid prediction class."
                );

            }

            const color = riskColors[riskLevel];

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

            $("resultMedicalId").textContent =
                data.medical_id;

            $("resultEncounter").textContent =
                data.encounter_id;

            $("resultAge").textContent =
                data.age ?? "Not available";

            $("resultGender").textContent =
                data.gender ?? "Not available";

            const stay = data.time_in_hospital;

            $("resultStay").textContent =
                stay == null
                    ? "Not available"
                    : `${stay} ${
                        String(stay) === "1"
                            ? "day"
                            : "days"
                    }`;

            $("resultModel").textContent =
                data.model ?? "Tuned Random Forest";

            $("resultDisclaimer").textContent =
                data.disclaimer ??
                "Historical research prediction " +
                "for academic demonstration only. " +
                "Not a current clinical assessment.";

            $("historicalResultSection").hidden =
                false;

            showPredictionStatus(
                "Historical prediction completed successfully."
            );

            $("historicalResultSection")
                .scrollIntoView({

                    behavior: "smooth",
                    block: "start"

                });

        } catch (error) {

            $("historicalResultSection").hidden =
                true;

            showPredictionStatus(
                error.message,
                true
            );

        } finally {

            setBusy(false);

        }

    }

);


// ==========================================
// SEARCH ANOTHER PATIENT
// ==========================================

$("searchAnotherPatient").addEventListener(

    "click",

    () => {

        if (busy) return;

        clearRecords();

        $("historicalMedicalId").value = "";

        showStatus("");

        setBusy(false);

        $("historicalSearchSection")
            .scrollIntoView({

                behavior: "smooth",
                block: "start"

            });

        $("historicalMedicalId").focus({

            preventScroll: true

        });

    }

);


// ==========================================
// INITIALIZE PAGE
// ==========================================

clearRecords();

setBusy(false);

loadDemoPatients();
