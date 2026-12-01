import json
import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from patient_service import database_session


logger = logging.getLogger(__name__)


class AssessmentInput(BaseModel):

    features: dict


def create_assessment_router(
    verify_google_user,
    PredictionRequest,
    predict_readmission
):

    router = APIRouter(
        prefix="/assessments",
        tags=["Assessment Management"]
    )

    # ======================================
    # FIND REGISTERED PATIENT
    # ======================================

    def get_medical_id(cursor, user):

        cursor.execute("""
            SELECT medical_id
            FROM patients
            WHERE BINARY firebase_uid = %s
        """, (user["sub"],))

        patient = cursor.fetchone()

        if not patient:

            raise HTTPException(
                status_code=404,
                detail="Please register your patient profile first."
            )

        return patient["medical_id"]


    # ======================================
    # CALCULATE PREDICTION AND SHAP
    # ======================================

    def calculate_prediction(features):

        from app import explain_prediction

        request = PredictionRequest(
            features=features
        )

        prediction = predict_readmission(request)

        probability = float(
            prediction["early_readmission_probability"]
        )

        if probability < 30:

            risk_level = "Low"

        elif probability < 60:

            risk_level = "Moderate"

        else:

            risk_level = "High"

        prediction["risk_level"] = risk_level

        explanation = None

        try:

            explanation = explain_prediction(
                request
            )

            json.dumps(
                explanation,
                allow_nan=False
            )

        except Exception:

            explanation = None

            logger.exception(
                "SHAP explanation unavailable"
            )

        return (
            prediction,
            explanation,
            probability,
            risk_level
        )


    # ======================================
    # JSON SERIALIZATION
    # ======================================

    def encode_json(value):

        if value is None:

            return None

        return json.dumps(
            value,
            allow_nan=False
        )


    def decode_json(value):

        if value is None:

            return None

        if isinstance(value, (str, bytes)):

            return json.loads(value)

        return value


    # ======================================
    # FORMAT ASSESSMENT RECORD
    # ======================================

    def format_record(record):

        record["features"] = decode_json(
            record.pop("input_data")
        )

        record["risk_probability"] = float(
            record["risk_probability"]
        )

        record["prediction"] = decode_json(
            record.pop("prediction_data")
        )

        record["explanation"] = decode_json(
            record.pop("explanation_data")
        )

        return record


    # ======================================
    # CREATE ASSESSMENT
    # ======================================

    @router.post("/", status_code=201)
    def create_assessment(
        request: AssessmentInput,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            get_medical_id(cursor, user)

        (
            prediction,
            explanation,
            probability,
            risk_level

        ) = calculate_prediction(
            request.features
        )

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                INSERT INTO assessments (
                    medical_id,
                    input_data,
                    risk_probability,
                    risk_level,
                    prediction_class,
                    prediction_data,
                    explanation_data
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (

                medical_id,

                encode_json(request.features),

                probability,

                risk_level,

                prediction["prediction"],

                encode_json(prediction),

                encode_json(explanation)

            ))

            assessment_id = cursor.lastrowid

        return {

            "message":
                "Assessment created successfully.",

            "assessment_id":
                assessment_id,

            "medical_id":
                medical_id,

            "risk_probability":
                probability,

            "risk_level":
                risk_level,

            "prediction":
                prediction,

            "explanation":
                explanation

        }


    # ======================================
    # READ ALL PERSONAL ASSESSMENTS
    # ======================================

    @router.get("/")
    def get_assessments(
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                SELECT *
                FROM assessments
                WHERE medical_id = %s
                ORDER BY created_at DESC,
                         assessment_id DESC
            """, (medical_id,))

            records = cursor.fetchall()

        return [

            format_record(record)

            for record in records

        ]


    # ======================================
    # READ SINGLE ASSESSMENT
    # ======================================

    @router.get("/{assessment_id}")
    def get_assessment(
        assessment_id: int,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                SELECT *
                FROM assessments
                WHERE assessment_id = %s
                    AND medical_id = %s
            """, (

                assessment_id,

                medical_id

            ))

            record = cursor.fetchone()

        if not record:

            raise HTTPException(
                status_code=404,
                detail="Assessment not found."
            )

        return format_record(record)


    # ======================================
    # UPDATE AND RECALCULATE ASSESSMENT
    # ======================================

    @router.put("/{assessment_id}")
    def update_assessment(
        assessment_id: int,
        request: AssessmentInput,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                SELECT assessment_id
                FROM assessments
                WHERE assessment_id = %s
                    AND medical_id = %s
            """, (

                assessment_id,

                medical_id

            ))

            if not cursor.fetchone():

                raise HTTPException(
                    status_code=404,
                    detail="Assessment not found."
                )

        (
            prediction,
            explanation,
            probability,
            risk_level

        ) = calculate_prediction(
            request.features
        )

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                SELECT assessment_id
                FROM assessments
                WHERE assessment_id = %s
                    AND medical_id = %s
                FOR UPDATE
            """, (

                assessment_id,

                medical_id

            ))

            if not cursor.fetchone():

                raise HTTPException(
                    status_code=404,
                    detail="Assessment not found."
                )

            cursor.execute("""
                UPDATE assessments
                SET input_data = %s,
                    risk_probability = %s,
                    risk_level = %s,
                    prediction_class = %s,
                    prediction_data = %s,
                    explanation_data = %s
                WHERE assessment_id = %s
                    AND medical_id = %s
            """, (

                encode_json(request.features),

                probability,

                risk_level,

                prediction["prediction"],

                encode_json(prediction),

                encode_json(explanation),

                assessment_id,

                medical_id

            ))

        return {

            "message":
                "Assessment updated successfully.",

            "assessment_id":
                assessment_id,

            "risk_probability":
                probability,

            "risk_level":
                risk_level,

            "prediction":
                prediction,

            "explanation":
                explanation

        }


    # ======================================
    # DELETE PERSONAL ASSESSMENT
    # ======================================

    @router.delete("/{assessment_id}")
    def delete_assessment(
        assessment_id: int,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            medical_id = get_medical_id(
                cursor,
                user
            )

            cursor.execute("""
                DELETE FROM assessments
                WHERE assessment_id = %s
                    AND medical_id = %s
            """, (

                assessment_id,

                medical_id

            ))

            if cursor.rowcount == 0:

                raise HTTPException(
                    status_code=404,
                    detail="Assessment not found."
                )

        return {

            "message":
                "Assessment deleted successfully."

        }


    return router