import os
from pathlib import Path

import mysql.connector
from dotenv import load_dotenv


# LOAD ENVIRONMENT VARIABLES

load_dotenv(
    Path(__file__).resolve().parent / ".env"
)


# DATABASE CONNECTION

def get_db_connection():

    return mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "3306")),
        user=os.environ["DB_USER"],
        password=os.environ["DB_PASSWORD"],
        database=os.getenv("DB_NAME", "readmit_care"),
        connection_timeout=10
    )


# DATABASE STATISTICS

def get_database_statistics():

    connection = get_db_connection()

    try:

        cursor = connection.cursor(dictionary=True)

        try:

            cursor.execute("""
                SELECT
                    COUNT(*) AS total_encounters,
                    COUNT(DISTINCT patient_nbr)
                        AS unique_patients
                FROM historical_records
            """)

            statistics = cursor.fetchone()

            cursor.execute("""
                SELECT COUNT(*) AS registered_patients
                FROM patients
            """)

            statistics.update(cursor.fetchone())

            cursor.execute("""
                SELECT COUNT(*) AS total_assessments
                FROM assessments
            """)

            statistics.update(cursor.fetchone())

            return statistics

        finally:
            cursor.close()

    finally:
        connection.close()


# CONNECTION TEST

if __name__ == "__main__":

    try:

        statistics = get_database_statistics()

        print("ReAdmit Care Database Service")
        print("-----------------------------")
        print("MySQL connected successfully!")
        print()

        for key, value in statistics.items():
            print(f"{key}: {value}")

    except Exception as error:

        print("Database error:", error)