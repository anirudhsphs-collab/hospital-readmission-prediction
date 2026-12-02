
import os
import re
import logging

from fastapi import APIRouter, Depends, HTTPException
from patient_service import database_session
from historical_service import predict_historical_record


logger = logging.getLogger(__name__)


# ==========================================
# HISTORICAL DATASET CONFIGURATION
# ==========================================

FULL_DATASET_ACCESS = (
    os.getenv("HISTORICAL_FULL_ACCESS", "false")
    .strip()
    .lower() == "true"
)


# Quick-access demonstration Medical IDs

DEMO_MEDICAL_IDS = {
    "88785891",
    "43140906",
    "23199021",
    "88227540",
    "1660293",
    "84428613"
}


DISCLAIMER = (
    "Historical research prediction for academic "
    "demonstration only. Not a current clinical "
    "risk assessment."
)


# ==========================================
# VALIDATE IDENTIFIERS
# ==========================================

def validate_identifier(value):

    if not re.fullmatch(r"[0-9]{1,30}", value):

        raise HTTPException(
            status_code=400,
            detail="Invalid historical identifier."
        )


def validate_demo_id(medical_id):

    validate_identifier(medical_id)

    if FULL_DATASET_ACCESS:

        return

    if medical_id not in DEMO_MEDICAL_IDS:

        raise HTTPException(
            status_code=404,
            detail=(
                "This Medical ID is not available "
                "in the current demonstration mode."
            )
        )


# ==========================================
# HISTORICAL PATIENT ROUTER
# ==========================================

def create_historical_router(verify_google_user):

    router = APIRouter(
        prefix="/historical",
        tags=["Historical Patient Records"]
    )


    # ======================================
    # AVAILABLE QUICK-ACCESS MEDICAL IDS
    # ======================================

    @router.get("/demo/patients")
    def get_demo_patients():

        return {

            "medical_ids": sorted(DEMO_MEDICAL_IDS),

            "full_dataset_access": FULL_DATASET_ACCESS,

            "data_type": (
                "Academic historical research dataset"
            ),

            "disclaimer": DISCLAIMER

        }


    # ======================================
    # SEARCH HISTORICAL PATIENT
    # ======================================

    @router.get("/demo/patients/{medical_id}")
    def search_demo_patient(medical_id: str):

        validate_demo_id(medical_id)

        with database_session() as cursor:

            cursor.execute("""
                SELECT
                    encounter_id,
                    patient_nbr AS medical_id,
                    age,
                    gender,
                    time_in_hospital
                FROM historical_records
                WHERE patient_nbr = %s
                ORDER BY CAST(encounter_id AS UNSIGNED)
            """, (medical_id,))

            records = cursor.fetchall()

        if not records:

            raise HTTPException(
                status_code=404,
                detail=(
                    "Medical ID not found in the "
                    "historical research dataset."
                )
            )

        return {

            "medical_id": medical_id,

            "total_encounters": len(records),

            "encounters": records,

            "data_type": "Historical research dataset",

            "disclaimer": DISCLAIMER

        }


    # ======================================
    # HISTORICAL RISK PREDICTION
    # ======================================

    @router.post(
        "/demo/predict/{medical_id}/{encounter_id}"
    )
    def demo_historical_prediction(
        medical_id: str,
        encounter_id: str
    ):

        validate_demo_id(medical_id)

        validate_identifier(encounter_id)

        with database_session() as cursor:

            cursor.execute("""
                SELECT *
                FROM historical_records
                WHERE patient_nbr = %s
                    AND encounter_id = %s
            """, (
                medical_id,
                encounter_id
            ))

            record = cursor.fetchone()

        if not record:

            raise HTTPException(
                status_code=404,
                detail=(
                    "Historical encounter not found "
                    "for the selected Medical ID."
                )
            )

        return build_prediction_response(
            medical_id,
            encounter_id,
            record
        )


    # ======================================
    # PROTECTED PATIENT SEARCH
    # ======================================

    @router.get("/patients/{medical_id}")
    def search_patient(
        medical_id: str,
        user: dict = Depends(verify_google_user)
    ):

        validate_identifier(medical_id)

        with database_session() as cursor:

            cursor.execute("""
                SELECT
                    h.encounter_id,
                    h.patient_nbr AS medical_id,
                    h.age,
                    h.gender,
                    h.time_in_hospital
                FROM historical_records h
                INNER JOIN historical_patient_links l
                    ON h.patient_nbr = l.patient_nbr
                INNER JOIN patients p
                    ON BINARY p.firebase_uid =
                       BINARY l.firebase_uid
                WHERE BINARY l.firebase_uid = %s
                    AND h.patient_nbr = %s
                ORDER BY CAST(h.encounter_id AS UNSIGNED)
            """, (
                user["sub"],
                medical_id
            ))

            records = cursor.fetchall()

        if not records:

            raise HTTPException(
                status_code=404,
                detail=(
                    "No authorized historical records found."
                )
            )

        return {

            "medical_id": medical_id,

            "total_encounters": len(records),

            "encounters": records,

            "data_type": "Historical research dataset",

            "disclaimer": DISCLAIMER

        }


    # ======================================
    # PROTECTED HISTORICAL PREDICTION
    # ======================================

    @router.post(
        "/predict/{medical_id}/{encounter_id}"
    )
    def historical_prediction(
        medical_id: str,
        encounter_id: str,
        user: dict = Depends(verify_google_user)
    ):

        validate_identifier(medical_id)

        validate_identifier(encounter_id)

        with database_session() as cursor:

            cursor.execute("""
                SELECT h.*
                FROM historical_records h
                INNER JOIN historical_patient_links l
                    ON h.patient_nbr = l.patient_nbr
                INNER JOIN patients p
                    ON BINARY p.firebase_uid =
                       BINARY l.firebase_uid
                WHERE BINARY l.firebase_uid = %s
                    AND h.patient_nbr = %s
                    AND h.encounter_id = %s
            """, (
                user["sub"],
                medical_id,
                encounter_id
            ))

            record = cursor.fetchone()

        if not record:

            raise HTTPException(
                status_code=404,
                detail=(
                    "No authorized historical encounter found."
                )
            )

        return build_prediction_response(
            medical_id,
            encounter_id,
            record
        )


    # ======================================
    # COMMON PREDICTION RESPONSE
    # ======================================

    def build_prediction_response(
        medical_id,
        encounter_id,
        record
    ):

        try:

            result = predict_historical_record(record)

            return {

                "medical_id": medical_id,

                "encounter_id": encounter_id,

                "age": record["age"],

                "gender": record["gender"],

                "time_in_hospital":
                    record["time_in_hospital"],

                **result,

                "disclaimer": DISCLAIMER

            }

        except Exception:

            logger.exception(
                "Historical prediction failed"
            )

            raise HTTPException(
                status_code=500,
                detail=(
                    "Unable to calculate "
                    "historical prediction."
                )
            )


    return router
