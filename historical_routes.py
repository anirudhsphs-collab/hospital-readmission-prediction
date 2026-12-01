import logging
import mysql.connector

from fastapi import APIRouter, Depends, HTTPException
from patient_service import database_session
from historical_service import predict_historical_record


logger = logging.getLogger(__name__)


def create_historical_router(verify_google_user):

    router = APIRouter(
        prefix="/historical",
        tags=["Historical Patient Records"]
    )

    # ======================================
    # SEARCH PATIENT BY MEDICAL ID
    # ======================================

    @router.get("/patients/{medical_id}")
    def search_patient(
        medical_id: str,
        user: dict = Depends(verify_google_user)
    ):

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
                detail="No authorized historical records found."
            )

        return {
            "medical_id": medical_id,
            "total_encounters": len(records),
            "encounters": records,
            "data_type": "Historical research demonstration"
        }


    # ======================================
    # AUTOMATIC HISTORICAL PREDICTION
    # ======================================

    @router.post("/predict/{medical_id}/{encounter_id}")
    def historical_prediction(
        medical_id: str,
        encounter_id: str,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            cursor.execute("""
                SELECT h.*
                FROM historical_records h
                INNER JOIN historical_patient_links l
                    ON h.patient_nbr = l.patient_nbr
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
                detail="No authorized historical encounter found."
            )

        try:

            result = predict_historical_record(record)

            return {
                "medical_id": medical_id,
                "encounter_id": encounter_id,
                "age": record["age"],
                "gender": record["gender"],
                "time_in_hospital": record["time_in_hospital"],
                **result,
                "disclaimer": (
                    "Historical research prediction for academic "
                    "demonstration only. Not a current clinical "
                    "risk assessment."
                )
            }

        except Exception:

            logger.exception(
                "Historical prediction failed"
            )

            raise HTTPException(
                status_code=500,
                detail="Unable to calculate historical prediction."
            )


    return router