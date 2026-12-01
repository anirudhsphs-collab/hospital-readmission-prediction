import logging
import uuid

import mysql.connector

from contextlib import contextmanager
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from database_service import get_db_connection


logger = logging.getLogger(__name__)


# ==========================================
# PATIENT REQUEST SCHEMA
# ==========================================

class PatientProfile(BaseModel):

    full_name: str = Field(min_length=1, max_length=100)
    age: int = Field(ge=0, le=120)
    gender: str = Field(min_length=1, max_length=20)
    phone: str | None = Field(default=None, max_length=20)


# ==========================================
# DATABASE SESSION
# ==========================================

@contextmanager
def database_session():

    connection = None
    cursor = None

    try:

        connection = get_db_connection()

        cursor = connection.cursor(dictionary=True)

        yield cursor

        connection.commit()

    except mysql.connector.IntegrityError:

        if connection is not None:
            connection.rollback()

        raise HTTPException(
            status_code=409,
            detail="Patient record already exists or conflicts."
        )

    except mysql.connector.Error:

        if connection is not None:
            connection.rollback()

        logger.exception("Patient database operation failed")

        raise HTTPException(
            status_code=503,
            detail="Patient database unavailable."
        )

    finally:

        if cursor is not None:
            cursor.close()

        if connection is not None:
            connection.close()


# ==========================================
# MEDICAL ID GENERATION
# ==========================================

def generate_medical_id():

    return "RC-" + uuid.uuid4().hex[:20].upper()


# ==========================================
# PATIENT ROUTES
# ==========================================

def create_patient_router(verify_google_user):

    router = APIRouter(
        prefix="/patients",
        tags=["Patient Management"]
    )

    # ======================================
    # CREATE - REGISTER PATIENT
    # ======================================

    @router.post("/register", status_code=201)
    def register_patient(
        request: PatientProfile,
        user: dict = Depends(verify_google_user)
    ):

        uid = user["sub"]
        email = user.get("email")

        if not email:
            raise HTTPException(
                status_code=400,
                detail="Verified email unavailable."
            )

        medical_id = generate_medical_id()

        with database_session() as cursor:

            cursor.execute("""
                SELECT medical_id
                FROM patients
                WHERE BINARY firebase_uid = %s
            """, (uid,))

            existing = cursor.fetchone()

            if existing:

                raise HTTPException(
                    status_code=409,
                    detail="Patient already registered."
                )

            cursor.execute("""
                INSERT INTO patients (
                    medical_id,
                    firebase_uid,
                    full_name,
                    email,
                    age,
                    gender,
                    phone
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """, (
                medical_id,
                uid,
                request.full_name,
                email,
                request.age,
                request.gender,
                request.phone
            ))

        return {
            "message": "Patient registered successfully",
            "medical_id": medical_id,
            "full_name": request.full_name,
            "email": email
        }


    # ======================================
    # READ - VIEW PATIENT PROFILE
    # ======================================

    @router.get("/me")
    def get_patient_profile(
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            cursor.execute("""
                SELECT
                    medical_id,
                    full_name,
                    email,
                    age,
                    gender,
                    phone,
                    created_at,
                    updated_at
                FROM patients
                WHERE BINARY firebase_uid = %s
            """, (user["sub"],))

            patient = cursor.fetchone()

            if not patient:

                raise HTTPException(
                    status_code=404,
                    detail="Patient profile not found."
                )

        return patient


    # ======================================
    # UPDATE - EDIT PATIENT PROFILE
    # ======================================

    @router.put("/me")
    def update_patient_profile(
        request: PatientProfile,
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            cursor.execute("""
                SELECT medical_id
                FROM patients
                WHERE BINARY firebase_uid = %s
                FOR UPDATE
            """, (user["sub"],))

            patient = cursor.fetchone()

            if not patient:

                raise HTTPException(
                    status_code=404,
                    detail="Patient profile not found."
                )

            cursor.execute("""
                UPDATE patients
                SET
                    full_name = %s,
                    age = %s,
                    gender = %s,
                    phone = %s
                WHERE BINARY firebase_uid = %s
            """, (
                request.full_name,
                request.age,
                request.gender,
                request.phone,
                user["sub"]
            ))

        return {
            "message": "Patient profile updated successfully",
            "medical_id": patient["medical_id"]
        }


    # ======================================
    # DELETE - REMOVE PATIENT PROFILE
    # ======================================

    @router.delete("/me")
    def delete_patient_profile(
        user: dict = Depends(verify_google_user)
    ):

        with database_session() as cursor:

            cursor.execute("""
                DELETE FROM patients
                WHERE BINARY firebase_uid = %s
            """, (user["sub"],))

            if cursor.rowcount == 0:

                raise HTTPException(
                    status_code=404,
                    detail="Patient profile not found."
                )

        return {
            "message": "Patient profile deleted successfully"
        }


    return router