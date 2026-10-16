# Agent dạng container CHỈ để demo (headless: không chụp được màn hình/khóa kiosk; số liệu dùng chế độ giả lập).
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /src
COPY agent/pom.xml ./pom.xml
RUN mvn -B -q dependency:go-offline || true
COPY agent/src ./src
RUN mvn -B -q -DskipTests package

FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /src/target/lcms-agent.jar agent.jar
ENV JAVA_TOOL_OPTIONS="-Dfile.encoding=UTF-8 -Djava.awt.headless=true"
ENTRYPOINT ["java", "-jar", "agent.jar"]
