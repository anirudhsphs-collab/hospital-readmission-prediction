import csv
import joblib
import pandas as pd
import numpy as np

from io import StringIO
from pathlib import Path
from database_service import get_db_connection


# ==========================================
# LOAD TRAINED MODEL
# ==========================================

MODEL_PATH = (
    Path(__file__).resolve().parent
    / "results"
    / "tuned_readmission_model.pkl"
)

model = joblib.load(MODEL_PATH)

FEATURES = list(model.feature_names_in_)

preprocessor = model.named_steps["preprocessor"]

NUMERICAL_FEATURES = list(
    next(
        columns
        for name, transformer, columns
        in preprocessor.transformers_
        if name == "num"
    )
)

CATEGORICAL_FEATURES = list(
    next(
        columns
        for name, transformer, columns
        in preprocessor.transformers_
        if name == "cat"
    )
)


# ==========================================
# CONVERT DATABASE RECORD TO MODEL INPUT
# ==========================================

def prepare_features(record):

    missing = [
        feature for feature in FEATURES
        if feature not in record
    ]

    if missing:

        raise ValueError(
            f"Missing model features: {missing}"
        )

    buffer = StringIO()

    writer = csv.DictWriter(
        buffer,
        fieldnames=FEATURES
    )

    writer.writeheader()

    writer.writerow({
        feature: record[feature]
        for feature in FEATURES
    })

    buffer.seek(0)

    input_df = pd.read_csv(
        buffer,
        dtype={
            feature: str
            for feature in CATEGORICAL_FEATURES
        },
        na_values=["?"]
    )

    for feature in NUMERICAL_FEATURES:

        input_df[feature] = pd.to_numeric(
            input_df[feature],
            errors="raise"
        )

    return input_df[FEATURES]


# ==========================================
# CALCULATE HISTORICAL READMISSION RISK
# ==========================================

def predict_historical_record(record):

    input_df = prepare_features(record)

    prediction = int(
        model.predict(input_df)[0]
    )

    positive_index = list(
        model.classes_
    ).index(1)

    probability = float(
        model.predict_proba(input_df)[0][positive_index]
    )

    probability = round(probability * 100, 2)

    if probability < 30:

        risk_level = "Low"

    elif probability < 60:

        risk_level = "Moderate"

    else:

        risk_level = "High"

    return {
        "prediction": prediction,
        "early_readmission_probability": probability,
        "risk_level": risk_level,
        "model": "Tuned Random Forest"
    }


# ==========================================
# LOCAL DATABASE AND MODEL TEST
# ==========================================

def test_historical_prediction():

    connection = get_db_connection()

    cursor = connection.cursor(dictionary=True)

    try:

        cursor.execute("""
            SELECT *
            FROM historical_records
            WHERE patient_nbr = %s
            ORDER BY CAST(encounter_id AS UNSIGNED)
            LIMIT 1
        """, ("88785891",))

        record = cursor.fetchone()

        if not record:

            print("Historical patient not found.")

            return

        features = prepare_features(record)

        result = predict_historical_record(record)

        print("====================================")
        print("ReAdmit Care - Historical Prediction")
        print("====================================")

        print("MySQL connection: Successful")
        print("Model loaded: Successful")

        print("Medical ID:", record["patient_nbr"])

        print("Encounter ID:", record["encounter_id"])

        print("Total model features:", len(FEATURES))

        print("Numerical features:", len(NUMERICAL_FEATURES))

        print("Categorical features:", len(CATEGORICAL_FEATURES))

        print("Input shape:", features.shape)

        print(
            "Readmission probability:",
            str(result["early_readmission_probability"]) + "%"
        )

        print("Risk level:", result["risk_level"])

        print("Prediction:", result["prediction"])

        print("====================================")
        print("Historical prediction successful!")
        print("Academic demonstration only.")
        print("====================================")

    finally:

        cursor.close()

        connection.close()


if __name__ == "__main__":

    test_historical_prediction()