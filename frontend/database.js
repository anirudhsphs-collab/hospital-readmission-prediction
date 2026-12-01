import {
    auth,
    getCurrentUser,
    getVerifiedToken
} from "./auth.js";


// ==========================================
// API CONFIGURATION
// ==========================================

const API = window.location.port === "5500"
    ? "http://127.0.0.1:8001"
    : window.location.origin;


// ==========================================
// AUTHENTICATED API REQUEST
// ==========================================

async function apiRequest(
    endpoint,
    method = "GET",
    body = null
) {

    const user = await getCurrentUser();

    if (!user) {

        throw new Error(
            "Please sign in with Google first."
        );

    }

    const ownerUid = user.uid;

    const token = await getVerifiedToken();

    if (auth.currentUser?.uid !== ownerUid) {

        throw new Error(
            "Authentication session changed."
        );

    }

    const options = {

        method,

        cache: "no-store",

        headers: {

            "Authorization": `Bearer ${token}`,

            "Content-Type": "application/json"

        }

    };

    if (body !== null) {

        options.body = JSON.stringify(body);

    }

    const response = await fetch(

        `${API}${endpoint}`,

        options

    );

    const data = await response.json()
        .catch(() => ({}));

    if (auth.currentUser?.uid !== ownerUid) {

        throw new Error(
            "Authentication session changed."
        );

    }

    if (!response.ok) {

        throw new Error(

            typeof data.detail === "string"

                ? data.detail

                : `Database request failed (${response.status})`

        );

    }

    return data;

}


// ==========================================
// GET PATIENT PROFILE
// ==========================================

export async function getUserProfile() {

    const profile = await apiRequest(
        "/patients/me"
    );

    return {

        ...profile,

        name: profile.full_name,

        photoURL: auth.currentUser?.photoURL || ""

    };

}


// ==========================================
// PROFILE COMPATIBILITY
// ==========================================

export async function saveUserProfile() {

    return await getUserProfile();

}


// ==========================================
// CREATE ASSESSMENT
// ==========================================

export async function saveAssessment({
    features
}) {

    const result = await apiRequest(

        "/assessments/",

        "POST",

        { features }

    );

    return String(
        result.assessment_id
    );

}


// ==========================================
// FORMAT MYSQL ASSESSMENT
// ==========================================

function formatAssessment(record) {

    const prediction = record.prediction || {

        prediction:
            record.prediction_class ?? null,

        early_readmission_probability:
            Number(record.risk_probability),

        risk_level:
            record.risk_level,

        result:
            record.prediction_class === 1

                ? "Early readmission predicted"

                : record.prediction_class === 0

                    ? "Early readmission not predicted"

                    : "Assessment completed.",

        model:
            "Tuned Random Forest"

    };

    return {

        id:
            String(record.assessment_id),

        assessment_id:
            record.assessment_id,

        medical_id:
            record.medical_id,

        features:
            record.features,

        prediction,

        explanation:
            record.explanation || null,

        createdAt: {

            toDate: () =>
                new Date(record.created_at)

        },

        updatedAt: {

            toDate: () =>
                new Date(record.updated_at)

        }

    };

}


// ==========================================
// READ ALL ASSESSMENTS
// ==========================================

export async function getAssessmentHistory() {

    const records = await apiRequest(
        "/assessments/"
    );

    return records.map(
        formatAssessment
    );

}


// ==========================================
// READ SINGLE ASSESSMENT
// ==========================================

export async function getAssessment(id) {

    const record = await apiRequest(

        `/assessments/${encodeURIComponent(id)}`

    );

    return formatAssessment(record);

}


// ==========================================
// UPDATE ASSESSMENT
// ==========================================

export async function updateAssessment(
    id,
    features
) {

    return await apiRequest(

        `/assessments/${encodeURIComponent(id)}`,

        "PUT",

        { features }

    );

}


// ==========================================
// DELETE ASSESSMENT
// ==========================================

export async function deleteAssessment(id) {

    return await apiRequest(

        `/assessments/${encodeURIComponent(id)}`,

        "DELETE"

    );

}