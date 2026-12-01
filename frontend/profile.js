import {
    auth,
    initializeOTP,
    getCurrentUser
} from "./auth.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";


// ==========================================
// CONFIGURATION
// ==========================================

const API = window.location.port === "5500"
    ? "http://127.0.0.1:8001"
    : window.location.origin;

const $ = id => document.getElementById(id);

let registered = false;
let editing = false;
let busy = false;
let sessionVersion = 0;

const editableFields = [
    "fullName",
    "patientAge",
    "patientGender",
    "patientPhone"
];


// ==========================================
// STATUS MESSAGES
// ==========================================

function showStatus(message, error = false) {

    $("profileStatus").textContent = message;

    $("profileStatus").className = error
        ? "error-text"
        : "success-text";
}


// ==========================================
// FORM CONTROLS
// ==========================================

function updateControls() {

    editableFields.forEach(id => {

        $(id).disabled = busy || !editing;

    });

    $("saveProfile").hidden = !editing;

    $("saveProfile").disabled = busy;

    $("editProfile").hidden = !registered || editing;

    $("editProfile").disabled = busy;

    $("deleteProfile").hidden = !registered;

    $("deleteProfile").disabled = busy;

    $("saveProfile").textContent = registered
        ? "Save Changes"
        : "Register Patient";
}


function setBusy(value) {

    busy = value;

    updateControls();
}


function setEditing(value) {

    editing = value;

    updateControls();
}


// ==========================================
// VERIFY ACCOUNT SESSION
// ==========================================

function verifySession(version, uid) {

    if (
        version !== sessionVersion ||
        auth.currentUser?.uid !== uid
    ) {

        throw new Error(
            "Account changed. Please try again."
        );
    }
}


// ==========================================
// AUTHENTICATED MYSQL API REQUEST
// ==========================================

async function apiRequest(
    endpoint,
    method = "GET",
    body = null
) {

    const version = sessionVersion;

    const user = await getCurrentUser();

    if (!user) {

        throw new Error(
            "Please sign in with Google."
        );
    }

    const token = await user.getIdToken();

    verifySession(version, user.uid);

    const options = {

        method,

        headers: {

            "Content-Type": "application/json",

            "Authorization": `Bearer ${token}`
        },

        cache: "no-store"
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

    verifySession(version, user.uid);

    if (!response.ok) {

        const error = new Error(

            typeof data.detail === "string"

                ? data.detail

                : "Request failed. Check your details."
        );

        error.status = response.status;

        throw error;
    }

    return data;
}


// ==========================================
// NEW PATIENT REGISTRATION INTERFACE
// ==========================================

function showRegistration(user) {

    registered = false;

    $("profileForm").reset();

    $("profileTitle").textContent =
        "Patient Registration";

    $("profileDescription").textContent =
        "Register to receive your unique Medical ID.";

    $("medicalId").textContent =
        "Generated after registration";

    $("fullName").value =
        user.displayName || "";

    $("patientEmail").value =
        user.email || "";

    setEditing(true);
}


// ==========================================
// DISPLAY EXISTING PATIENT PROFILE
// ==========================================

function displayProfile(profile) {

    registered = true;

    $("profileTitle").textContent =
        "My Patient Profile";

    $("profileDescription").textContent =
        "Your personal profile stored securely in MySQL.";

    $("medicalId").textContent =
        profile.medical_id;

    $("fullName").value =
        profile.full_name || "";

    $("patientEmail").value =
        profile.email || "";

    $("patientAge").value =
        profile.age ?? "";

    $("patientGender").value =
        profile.gender || "";

    $("patientPhone").value =
        profile.phone || "";

    setEditing(false);
}


// ==========================================
// READ PATIENT PROFILE
// ==========================================

async function loadProfile() {

    const version = sessionVersion;

    const user = await getCurrentUser();

    if (!user || version !== sessionVersion) {

        return;
    }

    setBusy(true);

    try {

        const profile = await apiRequest(
            "/patients/me"
        );

        verifySession(version, user.uid);

        displayProfile(profile);

        $("profileSection").hidden = false;

    } catch (error) {

        if (version !== sessionVersion) return;

        if (error.status === 404) {

            showRegistration(user);

            $("profileSection").hidden = false;

        } else {

            $("pageStatus").textContent =
                error.message;
        }

    } finally {

        if (version === sessionVersion) {

            setBusy(false);
        }
    }
}


// ==========================================
// CREATE AND UPDATE PATIENT PROFILE
// ==========================================

$("profileForm").addEventListener(

    "submit",

    async event => {

        event.preventDefault();

        if (busy || !editing) return;

        const version = sessionVersion;

        const profile = {

            full_name:
                $("fullName").value.trim(),

            age:
                Number($("patientAge").value),

            gender:
                $("patientGender").value,

            phone:
                $("patientPhone").value.trim() || null
        };

        if (!profile.full_name) {

            showStatus(
                "Please enter your full name.",
                true
            );

            return;
        }

        const wasRegistered = registered;

        setBusy(true);

        try {

            await apiRequest(

                wasRegistered
                    ? "/patients/me"
                    : "/patients/register",

                wasRegistered
                    ? "PUT"
                    : "POST",

                profile
            );

            if (version !== sessionVersion) return;

            await loadProfile();

            if (version !== sessionVersion) return;

            showStatus(

                wasRegistered

                    ? "Profile updated successfully."

                    : "Patient registered successfully."
            );

        } catch (error) {

            if (version === sessionVersion) {

                showStatus(error.message, true);
            }

        } finally {

            if (version === sessionVersion) {

                setBusy(false);
            }
        }
    }
);


// ==========================================
// EDIT PATIENT PROFILE
// ==========================================

$("editProfile").addEventListener(

    "click",

    () => {

        if (busy || !registered) return;

        setEditing(true);

        showStatus(
            "Edit your details and click Save Changes."
        );
    }
);


// ==========================================
// DELETE PATIENT PROFILE
// ==========================================

$("deleteProfile").addEventListener(

    "click",

    async () => {

        if (busy || !registered) return;

        const confirmed = window.confirm(

            "Delete your patient profile and all " +

            "associated MySQL assessments? " +

            "This cannot be undone. Your Google account " +

            "and existing Firestore history will not be deleted."
        );

        if (!confirmed) return;

        const version = sessionVersion;

        setBusy(true);

        try {

            await apiRequest(
                "/patients/me",
                "DELETE"
            );

            if (version !== sessionVersion) return;

            await loadProfile();

            if (version !== sessionVersion) return;

            showStatus(
                "Patient profile deleted successfully."
            );

        } catch (error) {

            if (version === sessionVersion) {

                showStatus(error.message, true);
            }

        } finally {

            if (version === sessionVersion) {

                setBusy(false);
            }
        }
    }
);


// ==========================================
// INITIALIZE GOOGLE AUTHENTICATION
// ==========================================

initializeOTP();


// ==========================================
// MONITOR AUTHENTICATION CHANGES
// ==========================================

onAuthStateChanged(auth, async () => {

    const version = ++sessionVersion;

    registered = false;
    editing = false;
    busy = false;

    $("profileSection").hidden = true;

    $("profileForm").reset();

    $("medicalId").textContent = "";

    $("pageStatus").textContent = "";

    $("profileStatus").textContent = "";

    updateControls();

    const user = await getCurrentUser();

    if (version !== sessionVersion) return;

    if (user) {

        await loadProfile();

    } else {

        $("pageStatus").textContent =
            "Sign in with Google to manage your profile.";
    }
});