# Backend de VitaSync para un hosting con contenedores (Render, Cloud Run, Fly…).
# Construir desde esta carpeta:  docker build -t vitasync-backend .
# Credenciales de Firebase: NO van en la imagen. Se entregan al ejecutar con FIREBASE_CREDENTIALS_PATH (archivo secreto) o FIREBASE_CREDENTIALS_JSON.

FROM maven:3.9-eclipse-temurin-21 AS construir
WORKDIR /obra
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=construir /obra/target/vitasync-backend.jar /app/vitasync-backend.jar
# Memoria acotada para planes gratuitos de 512 MB.
ENV JAVA_OPTS="-Xmx300m -XX:MaxMetaspaceSize=128m -XX:+UseSerialGC -Xss512k"
EXPOSE 8081
USER 1000
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/vitasync-backend.jar"]
